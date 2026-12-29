import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { usePalette } from "./Drive";
import "./pendientes.css";

// TODO (Angus): usá la misma variable de la URL del back que ya tenés en el proyecto.
const API = (import.meta.env.VITE_API_URL ?? "").replace(/\/+$/, "");
const PAGE = 80;

interface Caso {
  key: string;
  id: string;
  organismo: string;
  establecimiento: string;
  cuil: string;
  nombre: string;
  puesto: string;
  estudio: string;
  fecha: string;
  observacion: string;
  link: string | null;
  estado: string;
  comentario: string;
  usuario: string;
  actualizado: string;
  version: string;
}
type Guardado = Pick<Caso, "id" | "estado" | "comentario" | "usuario" | "actualizado" | "version">;
type Planilla = { id: string; nombre: string };
type Borrador = { estado: string; comentario: string };
type Orden = "viejo" | "nuevo" | "nombre";

const MENSAJES: Record<string, string> = {
  network: "No hay conexión con el servidor.",
  "rate-limit": "Demasiados pedidos seguidos. Esperá un minuto.",
  "pendientes/not-configured": "Falta configurar la conexión con Google en el servidor.",
  "pendientes/no-access": "La planilla no está compartida como Editor con la cuenta de servicio, o falta habilitar la API de Sheets.",
  "pendientes/sheet-not-found": "No se encontró la planilla. Revisá el ID configurado.",
  "pendientes/source-error": "La primera hoja muestra un error. Abrí la planilla y revisá su conexión de datos.",
  "pendientes/not-pending": "Ese caso ya no figura como pendiente. Tocá Actualizar.",
  "pendientes/conflict": "Otra persona cambió este caso. Ya ves la última versión: revisala antes de volver a guardar.",
  "pendientes/unavailable": "Google no respondió. Probá de nuevo en un rato.",
};

class ApiError extends Error {}

async function pedir<T>(path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API}/api/pendientes${path}`, {
      credentials: "include",
      ...(body === undefined
        ? {}
        : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    });
  } catch {
    throw new ApiError("network");
  }
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401) throw new ApiError("Tu sesión venció. Volvé a iniciar sesión.");
    const code = (data as { code?: unknown } | null)?.code;
    if (res.status === 403) throw new ApiError("No tenés permiso para hacer esto.");
    throw new ApiError(typeof code === "string" ? code : "unknown");
  }
  return data as T;
}

const textoError = (err: unknown) => {
  if (!(err instanceof ApiError)) return "Algo salió mal. Probá de nuevo.";
  return MENSAJES[err.message] ?? (err.message.includes(" ") ? err.message : "Algo salió mal. Probá de nuevo.");
};

const normalizar = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// Fechas de la planilla: dd/mm/aaaa
function aFecha(t: string): number | null {
  const m = /^(\d{1,2})\D(\d{1,2})\D(\d{4})/.exec(t);
  return m ? new Date(+m[3], +m[2] - 1, +m[1]).getTime() : null;
}
function diasDesde(t: string): number | null {
  const f = aFecha(t);
  return f === null ? null : Math.max(0, Math.round((new Date().setHours(0, 0, 0, 0) - f) / 86_400_000));
}
const unicos = (v: string[]) => [...new Set(v.filter(Boolean))].sort((a, b) => a.localeCompare(b, "es"));

// Lo que quedó sin guardar se conserva al cambiar de pestaña o dividir la pantalla.
// Solo en memoria: nunca en localStorage, porque son datos de salud.
let sinGuardar: Record<string, Borrador> = {};
let ultimaPlanilla = "";

// AdminDashboard.tsx le pasa su cabecera (pestañas y acciones) en `tabs`.
export default function Pendientes({ tabs }: { tabs?: ReactNode }) {
  const pal = usePalette();
  const raiz = pal.rootProps("pd");
  const [casos, setCasos] = useState<Caso[] | null>(null);
  const [planillas, setPlanillas] = useState<Planilla[]>([]);
  const [planilla, setPlanilla] = useState(ultimaPlanilla);
  const pedido = useRef(0);
  const [estados, setEstados] = useState<string[]>([]);
  const [cargando, setCargando] = useState(true);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);

  const [q, setQ] = useState("");
  const [organismo, setOrganismo] = useState("");
  const [estudio, setEstudio] = useState("");
  const [orden, setOrden] = useState<Orden>("viejo");
  const [estado, setEstado] = useState("");
  const [limite, setLimite] = useState(PAGE);

  const [elegido, setElegido] = useState<string | null>(null);
  const [abierto, setAbierto] = useState(false); // en pantallas angostas: lista o detalle
  const cuerpo = useRef<HTMLDivElement>(null);
  const [borradores, setBorradores] = useState<Record<string, Borrador>>(sinGuardar);
  const [guardando, setGuardando] = useState<string | null>(null);

  useEffect(() => {
    sinGuardar = borradores;
  }, [borradores]);

  // Si se cambia de planilla mientras carga otra, solo cuenta el último pedido.
  const cargar = useCallback(async (clave: string) => {
    const n = ++pedido.current;
    setCargando(true);
    try {
      const d = await pedir<{ estados: string[]; casos: Caso[] }>(`?planilla=${encodeURIComponent(clave)}`);
      if (n !== pedido.current) return false;
      setEstados(d.estados);
      setCasos(d.casos);
      return true;
    } catch (err) {
      if (n === pedido.current) setAviso({ ok: false, texto: textoError(err) });
      return false;
    } finally {
      if (n === pedido.current) setCargando(false);
    }
  }, []);

  const iniciar = useCallback(async () => {
    setCargando(true);
    try {
      const { planillas: lista } = await pedir<{ planillas: Planilla[] }>("/planillas");
      const clave = lista.some((p) => p.id === ultimaPlanilla) ? ultimaPlanilla : lista[0].id;
      ultimaPlanilla = clave;
      setPlanillas(lista);
      setPlanilla(clave);
      await cargar(clave);
    } catch (err) {
      setAviso({ ok: false, texto: textoError(err) });
      setCargando(false);
    }
  }, [cargar]);

  useEffect(() => {
    void iniciar();
  }, [iniciar]);

  const actualizar = () => {
    setAviso(null);
    void (planilla && planillas.length ? cargar(planilla) : iniciar());
  };

  const cambiarPlanilla = (clave: string) => {
    if (clave === planilla) return;
    ultimaPlanilla = clave;
    setPlanilla(clave);
    setCasos(null);
    setAviso(null);
    setOrganismo("");
    setEstudio("");
    setEstado("");
    setLimite(PAGE);
    setElegido(null);
    setAbierto(false);
    void cargar(clave);
  };

  useEffect(() => {
    if (!aviso?.ok) return;
    const t = setTimeout(() => setAviso(null), 3500);
    return () => clearTimeout(t);
  }, [aviso]);

  // Avisa antes de cerrar la pestaña si quedó algo sin guardar.
  const hayBorradores = Object.keys(borradores).length > 0;
  useEffect(() => {
    if (!hayBorradores) return;
    const frenar = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", frenar);
    return () => window.removeEventListener("beforeunload", frenar);
  }, [hayBorradores]);

  // En angosto el detalle reemplaza a la lista: se muestra desde arriba.
  useEffect(() => {
    if (abierto && (cuerpo.current?.clientWidth ?? 999) < 800) cuerpo.current?.scrollIntoView();
  }, [abierto]);

  const organismos = useMemo(() => unicos((casos ?? []).map((c) => c.organismo)), [casos]);
  const estudios = useMemo(() => unicos((casos ?? []).map((c) => c.estudio)), [casos]);

  const base = useMemo(() => {
    const texto = normalizar(q.trim());
    return (casos ?? []).filter(
      (c) =>
        (!organismo || c.organismo === organismo) &&
        (!estudio || c.estudio === estudio) &&
        (!texto ||
          normalizar([c.nombre, c.cuil, c.observacion, c.establecimiento, c.comentario].join(" ")).includes(texto))
    );
  }, [casos, q, organismo, estudio]);

  const visibles = useMemo(
    () =>
      base
        .filter((c) => !estado || c.estado === estado)
        .sort((a, b) => {
          if (orden === "nombre") return a.nombre.localeCompare(b.nombre, "es");
          const x = aFecha(a.fecha);
          const y = aFecha(b.fecha);
          if (x === null || y === null) return Number(x === null) - Number(y === null);
          return orden === "viejo" ? x - y : y - x;
        }),
    [base, estado, orden]
  );

  const actual = visibles.find((c) => c.key === elegido) ?? visibles[0] ?? null;

  // El mismo caso puede estar en las dos planillas: cada una tiene su borrador.
  const claveDe = (c: Caso) => `${planilla}|${c.id}`;

  const editar = (c: Caso, cambio: Partial<Borrador>) =>
    setBorradores((prev) => {
      const nuevo: Borrador = { ...(prev[claveDe(c)] ?? { estado: c.estado, comentario: c.comentario }), ...cambio };
      const { [claveDe(c)]: _, ...resto } = prev;
      return nuevo.estado === c.estado && nuevo.comentario === c.comentario ? resto : { ...resto, [claveDe(c)]: nuevo };
    });

  const guardar = async (c: Caso) => {
    const b = borradores[claveDe(c)];
    if (!b || guardando) return;
    setGuardando(claveDe(c));
    setAviso(null);
    try {
      const r = await pedir<Guardado>("/seguimiento", { planilla, id: c.id, ...b, version: c.version });
      setCasos((prev) => prev?.map((x) => (x.id === r.id ? { ...x, ...r } : x)) ?? prev);
      setBorradores(({ [claveDe(c)]: _, ...resto }) => resto);
      setAviso({ ok: true, texto: `Guardado: ${c.nombre}` });
    } catch (err) {
      const conflicto = err instanceof ApiError && err.message === "pendientes/conflict";
      if (conflicto && !(await cargar(planilla))) return;
      setAviso({ ok: false, texto: textoError(err) });
    } finally {
      setGuardando(null);
    }
  };

  const filtrar = (fn: () => void) => {
    fn();
    setLimite(PAGE);
  };

  return (
    <div className="pd-shell">
      <section {...raiz} className={`${raiz.className} ${tabs ? "is-panel" : ""}`}>
        {tabs}
        <header className="pd-head">
          <h1 className="pd-h1">Pendientes</h1>
          <div className="pd-tools">
            <button type="button" className="pd-link" onClick={actualizar} disabled={cargando}>
              {cargando ? "Cargando" : "Actualizar"}
            </button>
          </div>
        </header>

        {planillas.length > 1 && (
          <div className="pd-sources" role="group" aria-label="Elegir planilla">
            {planillas.map((p) => (
              <button
                key={p.id}
                type="button"
                aria-pressed={p.id === planilla}
                disabled={guardando !== null}
                onClick={() => cambiarPlanilla(p.id)}
              >
                {p.nombre}
              </button>
            ))}
          </div>
        )}

        <div className="pd-states" role="group" aria-label="Filtrar por estado">
          {["", ...estados].map((e) => (
            <button key={e || "todos"} type="button" aria-pressed={estado === e} onClick={() => filtrar(() => setEstado(e))}>
              <b>{casos ? base.filter((c) => !e || c.estado === e).length : "–"}</b>
              <span>{e || "Todos"}</span>
            </button>
          ))}
        </div>

        <div className="pd-filters">
          <label className="pd-search">
            <span>Buscar</span>
            <input
              type="search"
              value={q}
              maxLength={100}
              placeholder="Nombre, CUIL u observación"
              onChange={(e) => filtrar(() => setQ(e.target.value))}
            />
          </label>
          <label>
            <span>Organismo</span>
            <select value={organismo} onChange={(e) => filtrar(() => setOrganismo(e.target.value))}>
              <option value="">Todos</option>
              {organismos.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
          </label>
          <label>
            <span>Estudio</span>
            <select value={estudio} onChange={(e) => filtrar(() => setEstudio(e.target.value))}>
              <option value="">Todos</option>
              {estudios.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
          </label>
          <label>
            <span>Orden</span>
            <select value={orden} onChange={(e) => filtrar(() => setOrden(e.target.value as Orden))}>
              <option value="viejo">Más antiguos</option>
              <option value="nuevo">Más recientes</option>
              <option value="nombre">Apellido</option>
            </select>
          </label>
        </div>

        <p className={`pd-notice ${aviso ? (aviso.ok ? "is-ok" : "is-error") : ""}`} role="status">
          {aviso?.texto ??
            (casos
              ? visibles.length
                ? `${visibles.length} de ${casos.length} estudios`
                : casos.length
                  ? "No hay estudios con estos filtros."
                  : "No hay estudios pendientes de confirmación."
              : cargando
                ? "Cargando estudios"
                : "")}
        </p>

        {actual && (
          <div ref={cuerpo} className={`pd-body ${abierto ? "is-open" : ""}`}>
            <nav className="pd-list" aria-label="Estudios pendientes">
              <ol>
                {visibles.slice(0, limite).map((c) => {
                  const dias = diasDesde(c.fecha);
                  return (
                    <li key={c.key}>
                      <button
                        type="button"
                        className="pd-item"
                        aria-current={c.key === actual.key ? "true" : undefined}
                        onClick={() => {
                          setElegido(c.key);
                          setAbierto(true);
                        }}
                      >
                        <span className="pd-item-days">
                          {dias ?? "–"}
                          <small>{dias === 1 ? "día" : "días"}</small>
                        </span>
                        <span className="pd-item-main">
                          <span className="pd-item-name">{c.nombre}</span>
                          <span className="pd-item-study">{c.estudio}</span>
                        </span>
                        <span className="pd-item-state">{borradores[claveDe(c)] ? "Sin guardar" : c.estado}</span>
                      </button>
                    </li>
                  );
                })}
              </ol>
              {visibles.length > limite && (
                <button type="button" className="pd-link pd-more" onClick={() => setLimite((n) => n + PAGE)}>
                  Ver {Math.min(PAGE, visibles.length - limite)} más
                </button>
              )}
            </nav>

            <Detalle
              key={`${planilla}|${actual.key}`}
              caso={actual}
              estados={estados}
              borrador={borradores[claveDe(actual)]}
              guardando={guardando === claveDe(actual)}
              ocupado={guardando !== null}
              onEditar={(cambio) => editar(actual, cambio)}
              onGuardar={() => void guardar(actual)}
              onVolver={() => setAbierto(false)}
            />
          </div>
        )}
      </section>
    </div>
  );
}

function Detalle({ caso: c, estados, borrador, guardando, ocupado, onEditar, onGuardar, onVolver }: {
  caso: Caso;
  estados: string[];
  borrador?: Borrador;
  guardando: boolean;
  ocupado: boolean;
  onEditar: (cambio: Partial<Borrador>) => void;
  onGuardar: () => void;
  onVolver: () => void;
}) {
  const dias = diasDesde(c.fecha);
  const valor = borrador ?? c;
  const datos: [string, string][] = [
    ["CUIL", c.cuil],
    ["Puesto", c.puesto],
    ["Organismo", c.organismo],
    ["Establecimiento", c.establecimiento],
    ["Auditado", dias === null ? "Sin fecha de auditoría" : `${c.fecha}, hace ${dias} ${dias === 1 ? "día" : "días"}`],
  ];

  return (
    <article className="pd-stage" aria-label={`Estudio de ${c.nombre}`}>
      <button type="button" className="pd-link pd-back" onClick={onVolver}>
        Volver a la lista
      </button>
      <h2 className="pd-name">{c.nombre}</h2>
      <p className="pd-study">{c.estudio}</p>
      {c.observacion && <p className="pd-obs">{c.observacion}</p>}
      {c.link && (
        <a className="pd-link" href={c.link} target="_blank" rel="noopener noreferrer">
          Abrir estudio <span aria-hidden="true">↗</span>
        </a>
      )}

      <form
        className="pd-form"
        onSubmit={(e) => {
          e.preventDefault();
          onGuardar();
        }}
      >
        <fieldset disabled={guardando}>
          <legend>Estado</legend>
          <div className="pd-steps">
            {estados.map((e) => (
              <label key={e}>
                <input type="radio" name="pd-estado" checked={valor.estado === e} onChange={() => onEditar({ estado: e })} />
                <span>{e}</span>
              </label>
            ))}
          </div>
          <label className="pd-comment">
            <span>Comentario</span>
            <textarea
              rows={3}
              maxLength={2000}
              value={valor.comentario}
              onChange={(e) => onEditar({ comentario: e.target.value })}
            />
          </label>
        </fieldset>
        <div className="pd-actions">
          <button type="submit" className="pd-save" disabled={!borrador || ocupado}>
            {guardando ? "Guardando" : "Guardar cambios"}
          </button>
          {c.actualizado && (
            <p>
              Último cambio: {c.actualizado}, {c.usuario}
              {borrador && (
                <>
                  <br />
                  Guardado ahora: {c.estado}
                  {c.comentario && ` · ${c.comentario}`}
                </>
              )}
            </p>
          )}
        </div>
      </form>

      <dl className="pd-rows">
        {datos.map(([t, d]) => (
          <div key={t}>
            <dt>{t}</dt>
            <dd>{d || "Sin dato"}</dd>
          </div>
        ))}
      </dl>
    </article>
  );
}
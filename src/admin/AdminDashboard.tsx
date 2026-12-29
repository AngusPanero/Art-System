import { Suspense, lazy, useEffect, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent, PointerEvent } from "react";
import { useLocation } from "react-router-dom";
import axios from "axios";
import Loader from "../loader/Loader";
import ErrorMessage from "../processMessages/Error";
import "./adminDashboard.css";

// ─────────────────────────────────────────────────────────────────────────────
// Ruta /admin. El navbar elige qué componente se ve con el ancla de la URL
// (/admin#archivos, /admin#reuniones…). Acá se puede sumar un segundo panel al
// lado (pantalla dividida, con una línea que se arrastra) y la música de fondo.
//
// NO se renderiza ni se pide nada hasta que el servidor confirma con el token
// firmado que la cuenta es admin (verify-admin-access). El código de cada
// componente se descarga recién después, cuando se abre.
// ─────────────────────────────────────────────────────────────────────────────

// Para sumar uno: agregar una línea acá y otra en NavBarCorporate (mismo id).
// Cada componente recibe la prop `tabs` y la dibuja arriba, dentro de su raíz, para que tome su tema.
const PANELS = [
  { id: "archivos", label: "Archivos", Component: lazy(() => import("./pages/Drive")) },
  { id: "reuniones", label: "Reuniones", Component: lazy(() => import("./pages/Reuniones")) },
  { id: "mindfulness", label: "Mindfulness", Component: lazy(() => import("./pages/Mindfulness")) },
  { id: "pendientes", label: "Pendientes", Component: lazy(() => import("./pages/Pendientes")) },
];
// Se carga recién con acceso confirmado, igual que los componentes
const PalettePicker = lazy(() => import("./pages/Drive").then((m) => ({ default: m.PalettePicker })));
const panelOf = (id: string | null) => PANELS.find((p) => p.id === id) ?? null;

const SIDE_KEY = "dds_admin_side";
const RATIO_KEY = "dds_sistema_split";
const COLORS_KEY = "dds_colors"; // lo lee NavBarCorporate
const MIN = 25;
const MAX = 75;
const clamp = (n: number) => Math.min(MAX, Math.max(MIN, n));

function read<T>(key: string, parse: (raw: string) => T | null, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw == null ? fallback : parse(raw) ?? fallback;
  } catch {
    return fallback;
  }
}
function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* sin almacenamiento: funciona igual, solo no se recuerda */
  }
}

// Cualquier color CSS (incluido color-mix) → #rrggbb
let pixel: CanvasRenderingContext2D | null = null;
function toHex(color: string): string | null {
  if (!color) return null;
  if (!pixel) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    pixel = canvas.getContext("2d", { willReadFrequently: true });
  }
  if (!pixel) return null;
  pixel.clearRect(0, 0, 1, 1);
  pixel.fillStyle = color;
  pixel.fillRect(0, 0, 1, 1);
  const [r, g, b] = pixel.getImageData(0, 0, 1, 1).data;
  return `#${[r, g, b].map((n) => n.toString(16).padStart(2, "0")).join("")}`;
}

// ── Música de fondo ──────────────────────────────────────────────────
// Se genera en vivo con Web Audio (sin archivos ni servicios externos, sin
// derechos de autor): acordes suaves, bajo, piano eléctrico, batería muy baja
// y el "crujido" de vinilo del lo-fi. "Calma" es la versión sin batería y más lenta.
type MusicStyle = "lofi" | "calma";
const MUSIC_KEY = "dds_music";

const midi = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
// Fmaj7 → Em7 → Dm7 → Cmaj7 (bajada tranquila), con novenas
const CHORDS = [
  [53, 57, 60, 64, 67],
  [52, 55, 59, 62, 66],
  [50, 53, 57, 60, 64],
  [48, 52, 55, 59, 62],
];
const PENTA = [72, 74, 76, 79, 81, 84];

class Lofi {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private bus: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private crackle: AudioBufferSourceNode | null = null;
  private timer: number | null = null;
  private step = 0;
  private next = 0;
  style: MusicStyle = "lofi";
  volume = 0.5;

  private get spb() {
    return 60 / (this.style === "lofi" ? 72 : 56) / 4; // duración de una semicorchea
  }

  async start() {
    if (!this.ctx) {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new Ctx();
      const master = ctx.createGain();
      master.gain.value = 0;
      const warm = ctx.createBiquadFilter(); // tono cálido de lo-fi
      warm.type = "lowpass";
      warm.frequency.value = 3200;
      const bus = ctx.createGain();
      bus.connect(warm).connect(master).connect(ctx.destination);
      const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      this.ctx = ctx;
      this.master = master;
      this.bus = bus;
      this.noise = noise;
    }
    const ctx = this.ctx;
    await ctx.resume();
    this.startCrackle();
    this.master!.gain.cancelScheduledValues(ctx.currentTime);
    this.master!.gain.setTargetAtTime(this.volume * 1.6, ctx.currentTime, 0.8);
    this.step = 0;
    this.next = ctx.currentTime + 0.1;
    if (this.timer === null) this.timer = window.setInterval(() => this.schedule(), 90);
  }

  stop() {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    this.master.gain.setTargetAtTime(0, ctx.currentTime, 0.4);
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
    window.setTimeout(() => {
      this.crackle?.stop();
      this.crackle = null;
      if (this.timer === null) ctx.suspend();
    }, 1800);
  }

  setVolume(v: number) {
    this.volume = v;
    if (this.ctx && this.master && this.timer !== null) this.master.gain.setTargetAtTime(v * 1.6, this.ctx.currentTime, 0.2);
  }

  close() {
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
    this.ctx?.close();
    this.ctx = null;
  }

  private startCrackle() {
    const ctx = this.ctx!;
    if (this.crackle) return;
    // Vinilo: soplido muy bajo + clics sueltos
    const buf = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * 0.006 + (Math.random() < 0.0004 ? (Math.random() - 0.5) * 0.5 : 0);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 900;
    const g = ctx.createGain();
    g.gain.value = 0.06;
    src.connect(hp).connect(g).connect(this.bus!);
    src.start();
    this.crackle = src;
  }

  private schedule() {
    const ctx = this.ctx;
    if (!ctx) return;
    while (this.next < ctx.currentTime + 0.25) {
      this.play(this.step, this.next);
      this.step = (this.step + 1) % 64;
      this.next += this.spb;
    }
  }

  private env(t: number, peak: number, attack: number, hold: number, release: number) {
    const g = this.ctx!.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.setValueAtTime(peak, t + attack + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + hold + release);
    return g;
  }

  private tone(type: OscillatorType, freq: number, t: number, dur: number, out: AudioNode, detune = 0) {
    const o = this.ctx!.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    o.detune.value = detune;
    o.connect(out);
    o.start(t);
    o.stop(t + dur + 0.1);
  }

  private noiseHit(t: number, type: BiquadFilterType, freq: number, peak: number, decay: number) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = this.env(t, peak, 0.002, 0, decay);
    src.connect(f).connect(g).connect(this.bus!);
    src.start(t, Math.random());
    src.stop(t + decay + 0.05);
  }

  private play(step: number, t: number) {
    const ctx = this.ctx!;
    const bar = Math.floor(step / 16);
    const s = step % 16;
    const chord = CHORDS[bar];
    const lofi = this.style === "lofi";
    const swing = s % 2 ? this.spb * 0.18 : 0;
    const at = t + swing;
    const barDur = this.spb * 16;

    if (s === 0) {
      // Colchón de acordes
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = lofi ? 900 : 700;
      const g = this.env(t, 0.028, 1.2, barDur - 2, 1.6);
      lp.connect(g).connect(this.bus!);
      chord.slice(0, 4).forEach((n) => {
        this.tone("triangle", midi(n), t, barDur + 1, lp, -5);
        this.tone("triangle", midi(n), t, barDur + 1, lp, 5);
      });
    }
    // Bajo
    if (s === 0 || (lofi && s === 10)) {
      const g = this.env(t, 0.11, 0.03, 0.3, 1.2);
      g.connect(this.bus!);
      this.tone("sine", midi(chord[0] - 12), t, 1.6, g);
    }
    // Piano eléctrico (acorde suave a contratiempo)
    if (s === 0 || s === (lofi ? 6 : 8) || (lofi && s === 11)) {
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 1800;
      const g = this.env(at, 0.035, 0.01, 0.05, lofi ? 1.3 : 2.2);
      lp.connect(g).connect(this.bus!);
      chord.slice(1).forEach((n, i) => this.tone("sine", midi(n + 12), at + i * 0.012, 2.4, lp));
    }
    // Melodía: notas sueltas de la escala pentatónica
    if (s % 2 === 0 && Math.random() < (lofi ? 0.16 : 0.1)) {
      const g = this.env(at, 0.03, 0.02, 0.1, 1.6);
      g.connect(this.bus!);
      this.tone("sine", midi(PENTA[Math.floor(Math.random() * PENTA.length)]), at, 2, g);
    }
    if (!lofi) return;
    // Batería muy baja: bombo, tambor con escobilla y hi-hat
    if (s === 0 || s === 7 || s === 10) {
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(110, t);
      o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
      const g = this.env(t, 0.22, 0.004, 0.02, 0.28);
      o.connect(g).connect(this.bus!);
      o.start(t);
      o.stop(t + 0.4);
    }
    if (s === 4 || s === 12) this.noiseHit(at, "bandpass", 1700, 0.045, 0.22);
    if (s % 2 === 0) this.noiseHit(at, "highpass", 7500, s % 4 === 0 ? 0.014 : 0.008, 0.05);
  }
}

function readMusicPrefs(): { style: MusicStyle; vol: number } {
  try {
    const v = JSON.parse(localStorage.getItem(MUSIC_KEY) ?? "{}") as { style?: unknown; vol?: unknown };
    return {
      style: v.style === "calma" ? "calma" : "lofi",
      vol: typeof v.vol === "number" && v.vol >= 0 && v.vol <= 1 ? v.vol : 0.5,
    };
  } catch {
    return { style: "lofi", vol: 0.5 };
  }
}

type AccessStatus = "checking" | "ok" | "threat" | "refresh" | "blocked" | "banned" | "not-verified" | "denied";

export default function AdminDashboard() {
  const [access, setAccess] = useState<AccessStatus>("checking");
  const [incidentId, setIncidentId] = useState<string | null>(null);
  const [blockedMin, setBlockedMin] = useState<number | null>(null);
  const started = useRef(false);

  useEffect(() => {
    // Evita el doble pedido de React StrictMode en desarrollo
    if (started.current) return;
    started.current = true;
    axios
      .post(
        `${import.meta.env.VITE_API_URL}/security/verify-admin-access`,
        { path: window.location.pathname, tab: "dashboard" },
        { withCredentials: true, timeout: 60000 } // Render puede tardar en despertar
      )
      .then((res) => setAccess(res.data?.ok === true ? "ok" : "denied"))
      .catch((err) => {
        const data = err.response?.data;
        switch (data?.code) {
          case "SECURITY_THREAT":
            setIncidentId(typeof data.incidentId === "string" ? data.incidentId : null);
            setAccess("threat");
            return;
          case "SESSION_REFRESH_REQUIRED":
            setAccess("refresh");
            return;
          case "IP_BLOCKED":
            setBlockedMin(typeof data.retryAfterMinutes === "number" ? data.retryAfterMinutes : null);
            setAccess("blocked");
            return;
          case "USER_BANNED":
            setAccess("banned");
            return;
          case "auth/email-not-verified":
            setAccess("not-verified");
            return;
          default:
            setAccess("denied");
        }
      });
  }, []);

  // ── Paneles ── el principal sale del ancla; el del costado se recuerda.
  const { hash } = useLocation();
  const main = panelOf(hash.slice(1))?.id ?? PANELS[0].id;
  const [side, setSideState] = useState<string | null>(() => read(SIDE_KEY, (raw) => panelOf(raw)?.id ?? null, null));
  const previous = useRef(main);
  // Si en el navbar se elige el que ya está al costado, se intercambian.
  const shown = side !== main ? side : previous.current !== main ? previous.current : null;
  const setSide = (id: string | null) => {
    setSideState(id);
    write(SIDE_KEY, id ?? "");
  };
  useEffect(() => {
    if (side === main) {
      setSideState(shown);
      write(SIDE_KEY, shown ?? "");
    }
    previous.current = main;
  }, [main, side, shown]);

  const [ratio, setRatio] = useState(() => read(RATIO_KEY, (raw) => (Number.isFinite(Number(raw)) ? clamp(Number(raw)) : null), 50));
  const [dragging, setDragging] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const ratioRef = useRef(ratio);
  ratioRef.current = ratio;

  const prefs = useRef(readMusicPrefs());
  const player = useRef<Lofi | null>(null);
  const [playing, setPlaying] = useState(false);
  const [musicStyle, setMusicStyle] = useState<MusicStyle>(prefs.current.style);
  const [volume, setVolume] = useState(prefs.current.vol);

  // Al salir del dashboard se apaga y se libera el audio
  useEffect(() => () => player.current?.close(), []);

  // El navbar toma los colores del tema elegido en los paneles (también en la vista previa).
  useEffect(() => {
    const stage = stageRef.current;
    if (access !== "ok" || !stage) return;
    const root = document.documentElement;
    let raf = 0;
    const paint = () => {
      const panel = stage.querySelector("[data-palette]");
      if (!panel) return;
      const css = getComputedStyle(panel);
      const colors: Record<string, string> = {};
      for (const k of ["bg", "fg", "accent"]) {
        const value = toHex(css.getPropertyValue(`--${k}`).trim());
        if (!value) return;
        colors[k] = value;
        root.style.setProperty(`--nv-${k}`, value);
      }
      // Para que el Home y el navbar abran con el último tema elegido
      write(COLORS_KEY, JSON.stringify(colors));
    };
    const observer = new MutationObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(paint);
    });
    observer.observe(stage, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-palette", "data-invert", "class", "style"] });
    paint();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [access]);

  if (access === "checking") return <Loader />;
  if (access === "threat")
    return (
      <ErrorMessage
        errorMessage={
          "Amenaza de seguridad detectada: intento de acceso no autorizado a esta zona. " +
          "El incidente fue registrado con los datos de tu sesión y tu cuenta fue suspendida." +
          (incidentId ? ` Incidente: ${incidentId}` : "")
        }
      />
    );
  if (access === "refresh") return <ErrorMessage errorMessage="Tu cuenta se actualizó. Cerrá sesión y volvé a ingresar para acceder." />;
  if (access === "blocked")
    return (
      <ErrorMessage
        errorMessage={
          "Se detectaron demasiados intentos de acceso a esta zona desde tu conexión. El acceso quedó bloqueado temporalmente" +
          (blockedMin ? `: probá de nuevo en ${blockedMin} min.` : ".")
        }
      />
    );
  if (access === "banned") return <ErrorMessage errorMessage="Esta cuenta está suspendida. Contactate con DeepDev." />;
  if (access === "not-verified") return <ErrorMessage errorMessage="Verificá tu email antes de ingresar." />;
  if (access !== "ok") return <ErrorMessage errorMessage="No autorizado, por favor inicia sesión." />;

  // La música arranca solo con un clic (los navegadores no dejan reproducir solos)
  const saveMusic = (style: MusicStyle, vol: number) => write(MUSIC_KEY, JSON.stringify({ style, vol }));
  const toggleMusic = async () => {
    if (!player.current) player.current = new Lofi();
    const p = player.current;
    p.style = musicStyle;
    p.volume = volume;
    if (playing) {
      p.stop();
      setPlaying(false);
    } else {
      try {
        await p.start();
        setPlaying(true);
      } catch {
        setPlaying(false);
      }
    }
  };
  const changeStyle = (style: MusicStyle) => {
    setMusicStyle(style);
    saveMusic(style, volume);
    if (player.current) player.current.style = style;
  };
  const changeVolume = (v: number) => {
    setVolume(v);
    saveMusic(musicStyle, v);
    player.current?.setVolume(v);
  };

  // ── Divisor ──
  const saveRatio = (v = ratioRef.current) => write(RATIO_KEY, v.toFixed(1));
  const fromX = (clientX: number) => {
    const r = stageRef.current?.getBoundingClientRect();
    if (r) setRatio(clamp(((clientX - r.left) / r.width) * 100));
  };
  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
  };
  const onMove = (e: PointerEvent<HTMLDivElement>) => dragging && fromX(e.clientX);
  const onUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    e.currentTarget.releasePointerCapture(e.pointerId);
    setDragging(false);
    saveRatio();
  };
  const onDividerKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 10 : 2;
    const v =
      e.key === "ArrowLeft" ? ratio - step : e.key === "ArrowRight" ? ratio + step : e.key === "Home" ? MIN : e.key === "End" ? MAX : e.key === "Enter" ? 50 : null;
    if (v === null) return;
    e.preventDefault();
    setRatio(clamp(v));
    saveRatio(clamp(v));
  };

  const MainPanel = (panelOf(main) ?? PANELS[0]).Component;
  const sidePanel = panelOf(shown);

  const mainHeader = (
    <div className="ss-head is-main">
      <div className="ss-actions">
        <Suspense fallback={null}>
          <PalettePicker />
        </Suspense>
        <div className={`ss-music ${playing ? "is-on" : ""}`}>
          <button type="button" className="ss-act" onClick={toggleMusic} aria-pressed={playing} aria-label={playing ? "Apagar música" : "Prender música de fondo"}>
            <span className="ss-eq" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            {playing ? "Música" : "Música apagada"}
          </button>
          {playing && (
            <>
              <span className="ss-music-styles" role="radiogroup" aria-label="Estilo de música">
                {(["lofi", "calma"] as const).map((st) => (
                  <button key={st} type="button" role="radio" aria-checked={musicStyle === st} className={musicStyle === st ? "is-on" : ""} onClick={() => changeStyle(st)}>
                    {st === "lofi" ? "Lo-fi" : "Calma"}
                  </button>
                ))}
              </span>
              <input
                className="ss-vol"
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={volume}
                aria-label="Volumen"
                onChange={(e) => changeVolume(Number(e.target.value))}
              />
            </>
          )}
        </div>
        {!sidePanel && (
          <button type="button" className="ss-act" onClick={() => setSide(PANELS.find((p) => p.id !== main)?.id ?? null)}>
            <span className="ss-split-ico" aria-hidden="true" />
            Dividir pantalla
          </button>
        )}
      </div>
    </div>
  );

  const sideHeader = (
    <div className="ss-head">
      <nav className="ss-tabs" aria-label="Componente del panel derecho">
        {PANELS.filter((p) => p.id !== main).map((p) => (
          <button
            key={p.id}
            type="button"
            className={`ss-tab ${p.id === shown ? "is-on" : ""}`}
            aria-current={p.id === shown ? "true" : undefined}
            onClick={() => setSide(p.id)}
          >
            {p.label}
          </button>
        ))}
      </nav>
      <div className="ss-actions">
        <button type="button" className="ss-act" onClick={() => setSide(null)} aria-label="Cerrar el panel derecho">
          <span className="ss-close-ico" aria-hidden="true" />
          Cerrar
        </button>
      </div>
    </div>
  );

  return (
    <div
      ref={stageRef}
      className={`ss ${sidePanel ? "is-split" : ""} ${dragging ? "is-dragging" : ""}`}
      style={{ "--split": `${ratio}%` } as CSSProperties}
    >
      <section key={main} className="ss-pane" aria-label={panelOf(main)?.label}>
        <div className="ss-scroll">
          <Suspense fallback={<Loader />}>
            <MainPanel tabs={mainHeader} />
          </Suspense>
        </div>
      </section>

      {sidePanel && (
        <>
          <div
            className="ss-divider"
            role="separator"
            aria-orientation="vertical"
            aria-label="Ancho de los paneles"
            aria-valuemin={MIN}
            aria-valuemax={MAX}
            aria-valuenow={Math.round(ratio)}
            tabIndex={0}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
            onDoubleClick={() => {
              setRatio(50);
              saveRatio(50);
            }}
            onKeyDown={onDividerKey}
          />
          <section key={`side-${sidePanel.id}`} className="ss-pane" aria-label={sidePanel.label}>
            <div className="ss-scroll">
              <Suspense fallback={<Loader />}>
                <sidePanel.Component tabs={sideHeader} />
              </Suspense>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
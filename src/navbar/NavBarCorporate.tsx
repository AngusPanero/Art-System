import { useState, type CSSProperties } from "react";
import { Link, useLocation } from "react-router-dom";
import { UseSession } from "../contexts/SessionContext";
import LoginCorporate from "./LoginCorporate";
import "./navBarCorporate.css";

/**
 * NavBarCorporate — ART-SYSTEM
 * ---------------------------------------------------------
 * - Con sesión de admin: un ancla por componente (/admin#archivos…) y Cerrar sesión.
 * - Sin sesión: solo Iniciar sesión. No hay registro.
 * - Los colores salen del último tema elegido en los paneles (los guarda AdminDashboard).
 *
 * Mostrar u ocultar links es solo visual: el acceso lo decide siempre el servidor.
 */

// Mismos ids que PANELS en AdminDashboard.tsx
const SECTIONS = [
    { id: "archivos", label: "Archivos" },
    { id: "reuniones", label: "Reuniones" },
    { id: "mindfulness", label: "Mindfulness" },
    { id: "pendientes", label: "Pendientes" },
];

/* Al abrir la página se aplica el último tema guardado, antes del primer dibujo.
   Solo se aceptan colores #rrggbb: nada de lo guardado llega crudo a un estilo. */
try {
    const saved = JSON.parse(localStorage.getItem("dds_colors") ?? "null") as Record<string, unknown> | null;
    for (const k of ["bg", "fg", "accent"]) {
        const value = saved?.[k];
        if (typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value)) document.documentElement.style.setProperty(`--nv-${k}`, value);
    }
} catch {
    /* sin tema guardado: quedan los colores por defecto */
}

/* Texto tipo línea: cada letra sube con un pequeño retraso y deja ver su copia en color de acento */
const Roll = ({ text }: { text: string }) => (
    <>
        <span className="nav-corporate-sr">{text}</span>
        <span className="nav-corporate-roll" aria-hidden="true">
            {[...text].map((ch, i) => (
                <span key={i} style={{ "--i": i } as CSSProperties}>
                    {ch === " " ? "\u00A0" : ch}
                </span>
            ))}
        </span>
    </>
);

const NavBarCorporate = () => {
    const { user, handleLogout } = UseSession();
    const { pathname, hash } = useLocation();
    const [loginOpen, setLoginOpen] = useState(false);

    const inAdmin = /^\/admin\/?$/.test(pathname);
    const current = SECTIONS.some((s) => s.id === hash.slice(1)) ? hash.slice(1) : SECTIONS[0].id;

    return (
        <>
            <header className={`nav-corporate ${inAdmin ? "is-admin" : ""} ${pathname === "/" ? "is-home" : ""}`}>
                {user?.admin === true && (
                    <nav className="nav-corporate-links" aria-label="Secciones">
                        {SECTIONS.map((s) => {
                            const active = inAdmin && s.id === current;
                            return (
                                <Link
                                    key={s.id}
                                    to={`/admin#${s.id}`}
                                    className={`nav-corporate-link ${active ? "is-active" : ""}`}
                                    aria-current={active ? "page" : undefined}
                                >
                                    <Roll text={s.label} />
                                </Link>
                            );
                        })}
                    </nav>
                )}

                {user ? (
                    <button type="button" className="nav-corporate-link nav-corporate-session" onClick={handleLogout}>
                        <Roll text="Cerrar sesión" />
                    </button>
                ) : (
                    <button type="button" className="nav-corporate-link nav-corporate-session" onClick={() => setLoginOpen(true)}>
                        <Roll text="Iniciar sesión" />
                    </button>
                )}
            </header>

            {loginOpen && !user && <LoginCorporate closeLogin={() => setLoginOpen(false)} />}
        </>
    );
};

export default NavBarCorporate;
import type { CSSProperties } from "react";
import { Link } from "react-router-dom";
import { UseSession } from "../contexts/SessionContext";
import "./home.css";

// Portada de bienvenida: ocupa toda la pantalla y no tiene scroll.
// Los colores (--nv-bg, --nv-fg, --nv-accent) son los del último tema elegido en el sistema.

const PETALS = 18;
const TITLE = ["Bienvenida", "al sistema."];

const Home = () => {
    const { user } = UseSession();
    const today = new Intl.DateTimeFormat("es-AR", { weekday: "long", day: "numeric", month: "long" }).format(new Date());

    return (
        <main className="home">
            <svg className="home-rosette" viewBox="-500 -500 1000 1000" aria-hidden="true">
                <g>
                    {Array.from({ length: PETALS }, (_, i) => (
                        <ellipse key={i} rx="480" ry="150" transform={`rotate(${(i * 180) / PETALS})`} style={{ "--i": i } as CSSProperties} pathLength={1} />
                    ))}
                </g>
            </svg>

            <h1 className="home-title">
                {TITLE.map((line, i) => (
                    <span key={line} className="home-line">
                        <span style={{ "--i": i } as CSSProperties}>{line}</span>
                    </span>
                ))}
            </h1>

            <div className="home-foot">
                <p>{today}</p>
                {user?.admin === true && (
                    <Link to="/admin" className="home-enter">
                        Entrar
                    </Link>
                )}
            </div>
        </main>
    );
};

export default Home;
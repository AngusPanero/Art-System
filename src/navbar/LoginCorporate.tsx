import { useEffect, useRef, useState, type CSSProperties } from "react";
import "./loginCorporate.css";
import { UseSession } from "../contexts/SessionContext";

interface LoginProps {
    closeLogin: () => void
}

const EXIT_MS = 400;
const PIN_LENGTH = 4;

const PETALS = 18;
const TITLE = ["Bienvenida", "de nuevo."];

const LoginCorporate = ({ closeLogin }: LoginProps) => {
    const { handleLogin, handleResetPassword, loading, error, emailNotVerified, errorIsInfo, adminPinRequired, cancelAdminPin } = UseSession()

    const [ exit, setExit ] = useState(false);
    const [ email, setEmail ] = useState("");
    const [ password, setPassword ] = useState("");
    const [ visiblePassword, setVisiblePassword ] = useState<boolean>(false)

    // ── Clave de firma (solo admin, segundo paso) ─────────────────────────────
    // El campo aparece recién cuando el servidor confirmó la contraseña y dijo
    // que la cuenta firma. Para una cuenta común no cambia nada.
    const [ pin, setPin ] = useState("")
    const pinRef = useRef<HTMLInputElement>(null)
    const pinStep = adminPinRequired

    const isLoading = loading === true;
    const errorText = typeof error === "string" ? error : "";
    // Aviso positivo (ej: "Cuenta creada…"): lo marca el contexto, en cualquier idioma
    const isInfo = errorIsInfo;
    // Estado del campo de la clave: verificando / con error / esperando
    const pinStatus = !pinStep ? "idle" : isLoading ? "checking" : errorText ? "error" : "idle";

    // Cierra con animación y después ejecuta la acción
    const leaveThen = (action: () => void) => {
        setExit(true);
        setTimeout(action, EXIT_MS);
    };

    const handleClose = () => leaveThen(closeLogin);

    // Pantalla completa: cierra con Escape o con "Cerrar" (no hay "afuera")
    useEffect(() => {
        const handleKey = (e: KeyboardEvent) => e.key === "Escape" && handleClose();
        document.addEventListener("keydown", handleKey);
        document.body.style.overflow = "hidden";
        return () => {
            document.removeEventListener("keydown", handleKey);
            document.body.style.overflow = "";
        };
    }, []);

    // Cuando el servidor pide la clave: el campo aparece y toma el foco
    useEffect(() => {
        if (!pinStep) { setPin(""); return; }
        setTimeout(() => pinRef.current?.focus(), 0);
    }, [pinStep]);

    // Cambiar email o contraseña vuelve al primer paso (la clave es de esa cuenta)
    const onEmailChange = (value: string) => {
        setEmail(value);
        if (pinStep) cancelAdminPin();
    };
    const onPasswordChange = (value: string) => {
        setPassword(value);
        if (pinStep) cancelAdminPin();
    };

    const sendPin = async (value: string) => {
        const response = await handleLogin(email, password, value);
        if (response) {
            closeLogin();
            return;
        }
        // Clave incorrecta o bloqueada: se limpia y vuelve el foco
        setPin("");
        setTimeout(() => pinRef.current?.focus(), 0);
    };

    // Solo dígitos; con 4 se envía sola
    const onPinChange = (raw: string) => {
        if (isLoading) return;
        const value = raw.replace(/\D/g, "").slice(0, PIN_LENGTH);
        setPin(value);
        if (value.length === PIN_LENGTH) sendPin(value);
    };

    // handleLogin navega solo (/admin o /dashboard) y devuelve true si entró
    const loginSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (isLoading) return;
        if (pinStep) {
            if (pin.length === PIN_LENGTH) sendPin(pin);
            else pinRef.current?.focus();
            return;
        }
        const response = await handleLogin(email, password);
        if (response) {
            closeLogin();
        }
    }

    // Reenviar verificación: el backend la reenvía al intentar entrar con la
    // contraseña correcta, así solo puede pedirla el dueño de la cuenta
    const resendVerification = async () => {
        if (!email || !password) return;
        const response = await handleLogin(email, password);
        if (response) {
            closeLogin();
        }
    }

    const submitLabel = isLoading ? "Ingresando…" : "Ingresar";

    // Un solo renglón de aviso: el paso de la clave, un error o una confirmación
    const message = pinStep
        ? pinStatus === "checking" ? "Verificando la clave…" : errorText || "Ingresá los 4 dígitos de tu clave de firma."
        : emailNotVerified
            ? errorText || "Verificá tu email: hacé click en el link de activación que te enviamos."
            : errorText;
    const isError = Boolean(errorText) && !isInfo && !isLoading;

    return (
        <div className={`log-corp ${exit ? "is-exit" : ""}`} role="dialog" aria-modal="true" aria-labelledby="log-corp-title">
            <svg className="log-corp-rosette" viewBox="-500 -500 1000 1000" aria-hidden="true">
                <g>
                    {Array.from({ length: PETALS }, (_, i) => (
                        <ellipse key={i} rx="480" ry="150" transform={`rotate(${(i * 180) / PETALS})`} />
                    ))}
                </g>
            </svg>

            <div className="log-corp-bar">
                <a className="log-corp-brand" href="https://www.deepdev.com.ar" target="_blank" rel="noopener noreferrer">
                    System Powered By DeepDev
                </a>
                <button type="button" className="log-corp-close" onClick={handleClose}>
                    Cerrar
                </button>
            </div>

            <h2 className="log-corp-title" id="log-corp-title">
                {TITLE.map((line, i) => (
                    <span key={line} className="log-corp-row">
                        <span style={{ "--i": i } as CSSProperties}>{line}</span>
                    </span>
                ))}
            </h2>

            <form className={`log-corp-form ${pinStep ? "has-pin" : ""}`} onSubmit={loginSubmit}>
                <div className="log-corp-fields">
                    <div className="log-corp-field">
                        <label htmlFor="log-corp-email">Email</label>
                        <input
                            id="log-corp-email"
                            type="email"
                            autoComplete="email"
                            value={email}
                            onChange={(e) => onEmailChange(e.target.value)}
                            required
                            autoFocus
                        />
                    </div>

                    <div className="log-corp-field">
                        <label htmlFor="log-corp-password">Contraseña</label>
                        <input
                            id="log-corp-password"
                            type={visiblePassword ? "text" : "password"}
                            autoComplete="current-password"
                            value={password}
                            onChange={(e) => onPasswordChange(e.target.value)}
                            required
                        />
                        <button
                            type="button"
                            className="log-corp-toggle"
                            onClick={() => setVisiblePassword(!visiblePassword)}
                            aria-label={visiblePassword ? "Ocultar contraseña" : "Mostrar contraseña"}
                        >
                            {visiblePassword ? "Ocultar" : "Mostrar"}
                        </button>
                    </div>

                    {/* Clave de firma: solo si la contraseña fue correcta y la cuenta es admin */}
                    {pinStep && (
                        <div className="log-corp-field log-corp-pin">
                            <label htmlFor="log-corp-pin">Clave de firma</label>
                            <input
                                ref={pinRef}
                                id="log-corp-pin"
                                type="password"
                                inputMode="numeric"
                                pattern="[0-9]*"
                                autoComplete="one-time-code"
                                maxLength={PIN_LENGTH}
                                value={pin}
                                onChange={(e) => onPinChange(e.target.value)}
                                readOnly={isLoading}
                                aria-describedby="log-corp-msg"
                                aria-invalid={pinStatus === "error" || undefined}
                            />
                        </div>
                    )}

                    <button type="submit" className="log-corp-submit" disabled={isLoading}>
                        {submitLabel}
                    </button>
                </div>

                <div className="log-corp-foot">
                    <p id="log-corp-msg" className={`log-corp-msg ${isError ? "is-error" : ""}`} role="status">
                        {message}
                    </p>
                    {emailNotVerified && !pinStep && (
                        <button type="button" className="log-corp-text" onClick={resendVerification} disabled={!email || !password || isLoading}>
                            {isLoading ? "Enviando…" : "Reenviar email de verificación"}
                        </button>
                    )}
                    <button type="button" className="log-corp-text" onClick={() => handleResetPassword(email)}>
                        ¿Olvidaste tu contraseña?
                    </button>
                </div>
            </form>
        </div>
    );
};

export default LoginCorporate;
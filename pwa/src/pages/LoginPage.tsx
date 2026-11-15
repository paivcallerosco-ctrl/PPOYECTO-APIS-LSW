// Pantalla de inicio de sesión. Usa el mismo POST /auth que SesionBox.
import { useState, type FormEvent } from 'react';
import { iniciarSesion } from '../services/screenerApi';

interface Props { onInvitado: () => void }

// Velas decorativas del fondo: [apertura, máximo, mínimo, cierre]
const VELAS: [number, number, number, number][] = [
  [40, 48, 38, 46], [46, 52, 44, 50], [50, 53, 45, 47], [47, 55, 46, 54], [54, 60, 52, 58], [58, 61, 53, 55],
  [55, 57, 48, 50], [50, 58, 49, 57], [57, 65, 56, 63], [63, 68, 60, 61], [61, 64, 55, 57], [57, 65, 56, 64],
  [64, 72, 62, 70], [70, 74, 64, 66], [66, 70, 62, 69], [69, 78, 67, 76],
];
const yVela = (v: number) => 210 - v * 2;

export default function LoginPage({ onInvitado }: Props) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [verPw, setVerPw] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    setEnviando(true);
    setError(null);
    try {
      await iniciarSesion(email, password); // al guardarse la sesión, main.tsx cambia a la pantalla principal
    } catch (err) {
      setError((err as Error).message);
      setEnviando(false);
    }
  };

  return (
    <div className="login">
      <section className="login-hero" aria-label="Presentación">
  <svg className="login-velas" viewBox="0 0 640 220" preserveAspectRatio="none" aria-hidden="true">
    {VELAS.map(([o, h, l, c], i) => {
      const x = 20 + i * 38;
      return (
        <g key={i} className={c >= o ? 'vela-up' : 'vela-down'}>
          <line x1={x + 7} y1={yVela(h)} x2={x + 7} y2={yVela(l)} strokeWidth="1.5" />
          <rect x={x} y={yVela(Math.max(o, c))} width="14" height={Math.max(3, Math.abs(yVela(o) - yVela(c)))} rx="1.5" />
        </g>
      );
    })}
  </svg>

  <div className="login-marca">
    <span className="login-logo" aria-hidden="true">
      <svg width="20" height="20" viewBox="0 0 20 20" fill="none"><path d="M2 12 L7 12 L11 5 L18 17" stroke="#4c9be8" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
    </span>
    <span><b>Screener de opciones</b><small>Equipo Balines</small></span>
  </div>

  <div className="login-centro">
    <div>
      <h1>De la idea a la orden, <span>con datos reales.</span></h1>
      <p>Recomendaciones para PMCC, The Wheel, Ratio / Backspread y Gamma Scalping, calculadas con precios de mercado.</p>
    </div>

    <figure className="login-tarjeta">
      <figcaption><b>Ratio Spread: compra 1 call, vende 2</b><span>Ejemplo ADBE · por acción</span></figcaption>
      <svg viewBox="0 0 480 270" role="img" aria-label="Ganancia al vencimiento de un Ratio Spread: crédito de 5.67 hasta el strike 250, máximo de 20.67 en el strike 265, breakeven en 285.67 y pérdida sin límite después">
        <defs>
          <linearGradient id="gUp" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#22b573" stopOpacity=".38" /><stop offset="1" stopColor="#22b573" stopOpacity="0" /></linearGradient>
          <linearGradient id="gDown" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stopColor="#ef5350" stopOpacity=".34" /><stop offset="1" stopColor="#ef5350" stopOpacity="0" /></linearGradient>
        </defs>
        <path d="M30 141.65 L126.9 141.65 L223.9 66.65 L357.4 170 L30 170 Z" fill="url(#gUp)" />
        <path d="M357.4 170 L450 241.65 L450 170 Z" fill="url(#gDown)" />
        <line x1="30" y1="170" x2="450" y2="170" stroke="#2f3846" />
        <line x1="126.9" y1="40" x2="126.9" y2="250" stroke="#2f3846" strokeDasharray="3 4" />
        <line x1="223.9" y1="40" x2="223.9" y2="250" stroke="#2f3846" strokeDasharray="3 4" />
        <path className="pay-linea" d="M30 141.65 L126.9 141.65 L223.9 66.65 L357.4 170" fill="none" stroke="#22b573" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        <path className="pay-linea" d="M357.4 170 L450 241.65" fill="none" stroke="#ef5350" strokeWidth="2.6" strokeLinecap="round" />
        <circle cx="223.9" cy="66.65" r="9" fill="#22b573" opacity=".22" />
        <circle cx="223.9" cy="66.65" r="4.5" fill="#22b573" />
        <circle cx="357.4" cy="170" r="4.5" fill="#0b0e13" stroke="#f2f5f9" strokeWidth="1.5" />
        <text x="223.9" y="46" textAnchor="middle" fill="#f2f5f9" fontSize="12" fontFamily="IBM Plex Mono, monospace">máx +20.67</text>
        <text x="34" y="128" fill="#8b95a6" fontSize="11" fontFamily="IBM Plex Mono, monospace">+5.67 crédito</text>
        <text x="368" y="160" fill="#8b95a6" fontSize="11" fontFamily="IBM Plex Mono, monospace">BE 285.67</text>
        <text x="126.9" y="266" textAnchor="middle" fill="#8b95a6" fontSize="11" fontFamily="IBM Plex Mono, monospace">K1 · 250</text>
        <text x="223.9" y="266" textAnchor="middle" fill="#8b95a6" fontSize="11" fontFamily="IBM Plex Mono, monospace">K2 · 265</text>
        <text x="450" y="266" textAnchor="end" fill="#ff7b78" fontSize="11" fontFamily="IBM Plex Mono, monospace">pérdida sin límite</text>
      </svg>
    </figure>

    <div className="login-chips">
      <span><i />4 estrategias</span>
      <span><i />Datos de Alpaca</span>
      <span><i />Cuenta paper</span>
    </div>
  </div>
</section>

      <main className="login-form-lado">
        <div className="login-caja">
          <h2>Iniciar sesión</h2>
          <p className="login-sub">Entra para guardar y ejecutar posiciones. Para ver las recomendaciones no hace falta.</p>

          {error && <p className="login-error" role="alert">{error}</p>}

          <form onSubmit={enviar}>
            <label htmlFor="login-email">Correo electrónico</label>
            <input id="login-email" type="email" autoComplete="username" placeholder="tu@correo.com"
              value={email} onChange={(e) => setEmail(e.target.value)} required aria-invalid={error ? true : undefined} />

            <label htmlFor="login-pw">Contraseña</label>
            <div className="login-pw">
              <input id="login-pw" type={verPw ? 'text' : 'password'} autoComplete="current-password" placeholder="Tu contraseña"
                value={password} onChange={(e) => setPassword(e.target.value)} required aria-invalid={error ? true : undefined} />
              <button type="button" onClick={() => setVerPw((x) => !x)} aria-label={verPw ? 'Ocultar contraseña' : 'Mostrar contraseña'}>
                {verPw ? 'Ocultar' : 'Ver'}
              </button>
            </div>

            <button type="submit" className="login-entrar" disabled={enviando}>{enviando ? 'Entrando…' : 'Entrar'}</button>
          </form>

          <button type="button" className="login-invitado" onClick={onInvitado}>Seguir sin iniciar sesión</button>
          <p className="login-nota">La sesión vive solo en esta pestaña.</p>
        </div>
      </main>
    </div>
  );
}
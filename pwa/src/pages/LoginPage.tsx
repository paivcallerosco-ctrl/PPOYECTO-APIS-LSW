// Pantalla de inicio de sesión. Usa el mismo POST /auth que SesionBox.
import { useEffect, useState, type FormEvent } from 'react';
import { API_URL, iniciarSesion, registrarse } from '../services/screenerApi';
import { BASES, EVENTO_BASE, baseActual, guardarBase, type BaseId } from '../broker/baseDatos';
import { BROKERS, guardarBroker, leerBroker, type BrokerId } from '../broker/broker';

// Estado de cada broker según el backend (GET /brokers): sirve para avisar "sin llaves"
interface EstadoBroker { id: BrokerId; configurado: boolean; modo: string; falta: string | null }

// Velas decorativas del fondo: [apertura, máximo, mínimo, cierre]
const VELAS: [number, number, number, number][] = [
  [40, 48, 38, 46], [46, 52, 44, 50], [50, 53, 45, 47], [47, 55, 46, 54], [54, 60, 52, 58], [58, 61, 53, 55],
  [55, 57, 48, 50], [50, 58, 49, 57], [57, 65, 56, 63], [63, 68, 60, 61], [61, 64, 55, 57], [57, 65, 56, 64],
  [64, 72, 62, 70], [70, 74, 64, 66], [66, 70, 62, 69], [69, 78, 67, 76],
];
const yVela = (v: number) => 210 - v * 2;

interface Esquema {
  id: string; nombre: string; titulo: string; detalle: string; nota: string; aria: string;
  ideal: string; ganancia: string; perdida: string;
  verticales: { x: number; texto: string }[];
  areas: { d: string; tipo: 'up' | 'down' }[];
  lineas: { d: string; tipo: 'up' | 'down' }[];
  puntos: { x: number; y: number; tipo: 'max' | 'be' }[];
  textos: { x: number; y: number; t: string; ancla?: 'start' | 'middle' | 'end'; fuerte?: boolean; rojo?: boolean }[];
}

const VERDE = '#22b573';
const ROJO = '#ef5350';

// Diapositivas del carrusel: una por estrategia. Solo el Ratio Spread lleva números (ejemplo ADBE); el resto son esquemas.
const ESQUEMAS: Esquema[] = [
  {
    id: 'pmcc', nombre: 'PMCC',
    titulo: 'PMCC: compra una call a largo plazo, vende calls cortas',
    detalle: 'Esquema ilustrativo',
    nota: 'La call larga (LEAPS, muy dentro del dinero) hace de acción; las calls cortas cobran prima contra ella.',
    aria: 'Esquema de ganancia de un PMCC: pérdida limitada si la acción baja, ganancia que sube hasta el strike de la call corta y queda limitada después',
    ideal: 'Se espera una alza moderada', ganancia: 'Limitada', perdida: 'Limitada: el débito pagado',
    verticales: [{ x: 250, texto: 'strike de la call corta' }],
    areas: [
      { d: 'M30 170 L30 212 L110 200 L145 170 Z', tipo: 'down' },
      { d: 'M145 170 L250 80 L450 80 L450 170 Z', tipo: 'up' },
    ],
    lineas: [
      { d: 'M30 212 L110 200 L145 170', tipo: 'down' },
      { d: 'M145 170 L250 80 L450 80', tipo: 'up' },
    ],
    puntos: [{ x: 145, y: 170, tipo: 'be' }, { x: 250, y: 80, tipo: 'max' }],
    textos: [
      { x: 34, y: 234, t: 'pérdida limitada (débito pagado)' },
      { x: 350, y: 64, t: 'ganancia máxima (limitada)', ancla: 'middle', fuerte: true },
      { x: 136, y: 160, t: 'BE', ancla: 'end' },
    ],
  },
  {
    id: 'wheel', nombre: 'The Wheel',
    titulo: 'The Wheel: vende puts con efectivo, luego calls cubiertas',
    detalle: 'Esquema ilustrativo',
    nota: 'Cobras prima por vender el put; si te asignan las acciones, vendes calls cubiertas y repites el ciclo.',
    aria: 'Esquema de ganancia de un put vendido: ganancia máxima igual a la prima desde el strike hacia arriba, y pérdida creciente si la acción baja del strike',
    ideal: 'Acción estable o al alza que sí quieres tener', ganancia: 'La prima cobrada', perdida: 'Alta si la acción cae mucho',
    verticales: [{ x: 250, texto: 'strike del put' }],
    areas: [
      { d: 'M40 170 L40 250.5 L186.4 170 Z', tipo: 'down' },
      { d: 'M186.4 170 L250 135 L450 135 L450 170 Z', tipo: 'up' },
    ],
    lineas: [
      { d: 'M40 250.5 L186.4 170', tipo: 'down' },
      { d: 'M186.4 170 L250 135 L450 135', tipo: 'up' },
    ],
    puntos: [{ x: 186.4, y: 170, tipo: 'be' }, { x: 250, y: 135, tipo: 'max' }],
    textos: [
      { x: 350, y: 119, t: 'prima cobrada (ganancia máxima)', ancla: 'middle', fuerte: true },
      { x: 80, y: 246, t: 'pérdida si la acción baja' },
      { x: 178, y: 160, t: 'BE', ancla: 'end' },
    ],
  },
  {
    id: 'ratio', nombre: 'Ratio Spread',
    titulo: 'Ratio Spread: compra 1 call, vende 2',
    detalle: 'Ejemplo ADBE · por acción',
    nota: 'Gana con poco movimiento y tiene un máximo en el strike vendido; si la acción sube mucho, la pérdida no tiene límite.',
    aria: 'Ganancia al vencimiento de un Ratio Spread: crédito de 5.67 hasta el strike 250, máximo de 20.67 en el strike 265, breakeven en 285.67 y pérdida sin límite después',
    ideal: 'Volatilidad cara y bajando', ganancia: 'Limitada: máximo en K2', perdida: 'Sin límite si sube mucho',
    verticales: [{ x: 126.9, texto: 'K1 · 250' }, { x: 223.9, texto: 'K2 · 265' }],
    areas: [
      { d: 'M30 141.65 L126.9 141.65 L223.9 66.65 L357.4 170 L30 170 Z', tipo: 'up' },
      { d: 'M357.4 170 L450 241.65 L450 170 Z', tipo: 'down' },
    ],
    lineas: [
      { d: 'M30 141.65 L126.9 141.65 L223.9 66.65 L357.4 170', tipo: 'up' },
      { d: 'M357.4 170 L450 241.65', tipo: 'down' },
    ],
    puntos: [{ x: 223.9, y: 66.65, tipo: 'max' }, { x: 357.4, y: 170, tipo: 'be' }],
    textos: [
      { x: 223.9, y: 46, t: 'máx +20.67', ancla: 'middle', fuerte: true },
      { x: 34, y: 128, t: '+5.67 crédito' },
      { x: 368, y: 160, t: 'BE 285.67' },
      { x: 450, y: 266, t: 'pérdida sin límite', ancla: 'end', rojo: true },
    ],
  },
  {
    id: 'gamma', nombre: 'Gamma Scalping',
    titulo: 'Gamma Scalping: compra un straddle y ajusta la delta',
    detalle: 'Esquema ilustrativo',
    nota: 'Compras call y put al mismo strike y compras o vendes acciones para mantener la delta en cero: gana si el precio se mueve mucho.',
    aria: 'Esquema de ganancia de un straddle comprado: pérdida máxima igual a la prima pagada en el strike, y ganancia que crece hacia ambos lados',
    ideal: 'Se mueve más de lo esperado', ganancia: 'Alta si se mueve mucho', perdida: 'La prima pagada',
    verticales: [{ x: 240, texto: 'strike del straddle' }],
    areas: [
      { d: 'M30 170 L30 47 L183.75 170 Z', tipo: 'up' },
      { d: 'M183.75 170 L240 215 L296.25 170 Z', tipo: 'down' },
      { d: 'M296.25 170 L450 47 L450 170 Z', tipo: 'up' },
    ],
    lineas: [
      { d: 'M30 47 L183.75 170', tipo: 'up' },
      { d: 'M183.75 170 L240 215 L296.25 170', tipo: 'down' },
      { d: 'M296.25 170 L450 47', tipo: 'up' },
    ],
    puntos: [{ x: 183.75, y: 170, tipo: 'be' }, { x: 296.25, y: 170, tipo: 'be' }],
    textos: [
      { x: 240, y: 30, t: 'gana si se mueve mucho', ancla: 'middle', fuerte: true },
      { x: 240, y: 240, t: 'pérdida máxima = prima pagada', ancla: 'middle' },
      { x: 176, y: 187, t: 'BE', ancla: 'end' },
      { x: 304, y: 187, t: 'BE' },
    ],
  },
];

// Campo de contraseña con el ojo para mostrarla u ocultarla (lo usan el login y el registro)
function CampoPw({ id, etiqueta, valor, onCambio, placeholder, autoComplete, invalido, minLength }: {
  id: string; etiqueta: string; valor: string; onCambio: (v: string) => void; placeholder: string;
  autoComplete: string; invalido: boolean; minLength?: number;
}) {
  const [ver, setVer] = useState(false);
  return (
    <>
      <label htmlFor={id}>{etiqueta}</label>
      <div className="login-pw">
        <input id={id} type={ver ? 'text' : 'password'} autoComplete={autoComplete} placeholder={placeholder} minLength={minLength}
          value={valor} onChange={(ev) => onCambio(ev.target.value)} required aria-invalid={invalido ? true : undefined} />
        <button type="button" onClick={() => setVer((x) => !x)} aria-label={ver ? 'Ocultar contraseña' : 'Mostrar contraseña'}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            {ver ? (
              <>
                <path d="M3 3l18 18" />
                <path d="M10.6 6.1A9.8 9.8 0 0 1 12 6c5 0 8.5 4 9.5 6a12.6 12.6 0 0 1-2.6 3.4" />
                <path d="M6.6 6.7C4.4 8.1 2.9 10.3 2.5 12c1 2 4.5 6 9.5 6 1.5 0 2.8-.4 4-.9" />
                <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
              </>
            ) : (
              <>
                <path d="M2.5 12C3.5 10 7 6 12 6s8.5 4 9.5 6c-1 2-4.5 6-9.5 6s-8.5-4-9.5-6z" />
                <circle cx="12" cy="12" r="3" />
              </>
            )}
          </svg>
        </button>
      </div>
    </>
  );
}

// Broker con el que cargó la página. Algunas pantallas lo leen una sola vez al cargar, así que si la persona lo cambia en el
// login, la página se recarga justo después de entrar (y no antes, para no borrarle el correo y la contraseña que escribió).
const BROKER_AL_CARGAR = leerBroker();

// En el login solo se ofrecen Alpaca y Webull (IBKR no se usa). Si el navegador tenía guardado IBKR, se pasa a Alpaca.
const BROKERS_LOGIN = BROKERS.filter((b) => b.id !== 'ibkr');
const brokerInicial = (): BrokerId => {
  const b = leerBroker();
  if (BROKERS_LOGIN.some((x) => x.id === b)) return b;
  guardarBroker('alpaca');
  return 'alpaca';
};

const TOTAL = ESQUEMAS.length;
const MS_POR_DIAPOSITIVA = 7000;

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [modo, setModo] = useState<'login' | 'registro'>('login');
  const [nombre, setNombre] = useState('');
  const [confirmar, setConfirmar] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [bd, setBd] = useState<BaseId>(baseActual); // base de datos para TODA la sesión (viaja en x-database)

  // Si el panel flotante cambia la base, este selector se actualiza
  useEffect(() => {
    const leer = () => setBd(baseActual());
    window.addEventListener(EVENTO_BASE, leer);
    return () => window.removeEventListener(EVENTO_BASE, leer);
  }, []);

  // Broker elegido: cambiarlo NO recarga la página en el login (se conservan los campos); la recarga ocurre al entrar
  const [broker, setBroker] = useState<BrokerId>(brokerInicial);
  const [estadoBrokers, setEstadoBrokers] = useState<EstadoBroker[] | null>(null);
  useEffect(() => {
    const ac = new AbortController();
    fetch(`${API_URL}/brokers`, { signal: ac.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => setEstadoBrokers(j?.data?.brokers ?? null))
      .catch(() => setEstadoBrokers(null)); // si el backend no responde, los selectores funcionan igual
    return () => ac.abort();
  }, []);
  const infoBroker = (id: BrokerId) => estadoBrokers?.find((b) => b.id === id);
  const elegido = infoBroker(broker);
  const cambiarBroker = (id: BrokerId) => { if (id !== broker && guardarBroker(id)) setBroker(id); };

  // Carrusel
  const [idx, setIdx] = useState(0); // 0 = PMCC; pon 2 para empezar en Ratio Spread
  const [pausa, setPausa] = useState(false); // mouse o foco dentro del carrusel

  const ir = (i: number) => setIdx(((i % TOTAL) + TOTAL) % TOTAL);

  // Avanza solo; el temporizador se reinicia cada vez que cambia la diapositiva (también al saltar con los puntos)
  useEffect(() => {
    if (pausa) return;
    const t = setTimeout(() => setIdx((i) => (i + 1) % TOTAL), MS_POR_DIAPOSITIVA);
    return () => clearTimeout(t);
  }, [pausa, idx]);

  const cambiarModo = (m: 'login' | 'registro') => { setModo(m); setError(null); setPassword(''); setConfirmar(''); };

  const enviar = async (ev: FormEvent) => {
    ev.preventDefault();
    setError(null);
    if (modo === 'registro' && password !== confirmar) { setError('Las contraseñas no coinciden.'); return; }
    setEnviando(true);
    try {
      // En los dos casos se guarda la sesión: main.tsx cambia solo a la pantalla principal
      if (modo === 'registro') await registrarse(nombre.trim(), email, password);
      else await iniciarSesion(email, password);
      // Si cambió el broker, se recarga para que toda la app lo use (la sesión ya quedó guardada y no se pierde)
      if (leerBroker() !== BROKER_AL_CARGAR) window.location.reload();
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

          <div
            className="login-carrusel" role="region" aria-roledescription="carrusel" aria-label="Estrategias del screener"
            onMouseEnter={() => setPausa(true)} onMouseLeave={() => setPausa(false)}
            onFocus={() => setPausa(true)} onBlur={() => setPausa(false)}
          >
            <div className="login-visor">
              <div className="login-pista" style={{ transform: `translateX(-${idx * 100}%)` }} aria-live="off">
                {ESQUEMAS.map((e, i) => (
                  <figure
                    key={e.id} className={`login-slide${i === idx ? ' activa' : ''}`}
                    role="group" aria-roledescription="diapositiva" aria-label={`${i + 1} de ${TOTAL}`} aria-hidden={i !== idx}
                  >
                    <figcaption><b>{e.titulo}</b><span>{e.detalle}</span></figcaption>

                    <svg viewBox="0 0 480 270" role="img" aria-label={e.aria}>
                      <defs>
                        <linearGradient id={`gUp-${e.id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={VERDE} stopOpacity=".38" /><stop offset="1" stopColor={VERDE} stopOpacity="0" /></linearGradient>
                        <linearGradient id={`gDown-${e.id}`} x1="0" y1="1" x2="0" y2="0"><stop offset="0" stopColor={ROJO} stopOpacity=".34" /><stop offset="1" stopColor={ROJO} stopOpacity="0" /></linearGradient>
                      </defs>
                      {e.areas.map((a, k) => <path key={k} d={a.d} fill={`url(#${a.tipo === 'up' ? 'gUp' : 'gDown'}-${e.id})`} />)}
                      <line x1="30" y1="170" x2="450" y2="170" stroke="#2f3846" />
                      {e.verticales.map((v) => <line key={v.x} x1={v.x} y1="40" x2={v.x} y2="250" stroke="#2f3846" strokeDasharray="3 4" />)}
                      {e.lineas.map((l, k) => (
                        <path key={k} className="pay-linea" d={l.d} fill="none" stroke={l.tipo === 'up' ? VERDE : ROJO} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
                      ))}
                      {e.puntos.map((p, k) => p.tipo === 'max' ? (
                        <g key={k}><circle cx={p.x} cy={p.y} r="9" fill={VERDE} opacity=".22" /><circle cx={p.x} cy={p.y} r="4.5" fill={VERDE} /></g>
                      ) : (
                        <circle key={k} cx={p.x} cy={p.y} r="4.5" fill="#0b0e13" stroke="#f2f5f9" strokeWidth="1.5" />
                      ))}
                      {e.textos.map((t, k) => (
                        <text key={k} x={t.x} y={t.y} textAnchor={t.ancla ?? 'start'} fill={t.rojo ? '#ff7b78' : t.fuerte ? '#f2f5f9' : '#8b95a6'}
                          fontSize={t.fuerte ? 12 : 11} fontFamily="IBM Plex Mono, monospace">{t.t}</text>
                      ))}
                      {e.verticales.map((v) => (
                        <text key={v.x} x={v.x} y="266" textAnchor="middle" fill="#8b95a6" fontSize="11" fontFamily="IBM Plex Mono, monospace">{v.texto}</text>
                      ))}
                    </svg>

                    <p className="login-slide-nota">{e.nota}</p>
                    <dl className="login-datos">
                      <div><dt>Ideal cuando</dt><dd>{e.ideal}</dd></div>
                      <div><dt>Ganancia máx.</dt><dd>{e.ganancia}</dd></div>
                      <div><dt>Pérdida máx.</dt><dd>{e.perdida}</dd></div>
                    </dl>
                  </figure>
                ))}
              </div>
            </div>

            <div className="login-controles">
              <div className="login-puntos">
                {ESQUEMAS.map((e, i) => (
                  <button key={e.id} type="button" aria-label={`Ir a ${e.nombre}`} aria-current={i === idx} onClick={() => ir(i)}><span /></button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      <main className="login-form-lado">
        <div className="login-caja">
          <h2>{modo === 'login' ? 'Iniciar sesión' : 'Crear cuenta'}</h2>
          <p className="login-sub">{modo === 'login' ? 'Entra para guardar y ejecutar posiciones.' : 'Tu cuenta se guarda en la base de datos que elijas.'}</p>

          {error && <p className="login-error" role="alert">{error}</p>}

          <form onSubmit={enviar}>
            {modo === 'registro' && (
              <>
                <label htmlFor="login-nombre">Nombre</label>
                <input id="login-nombre" type="text" autoComplete="name" placeholder="Tu nombre" minLength={2}
                  value={nombre} onChange={(ev) => setNombre(ev.target.value)} required />
              </>
            )}

            <label htmlFor="login-email">Correo electrónico</label>
            <input id="login-email" type="email" autoComplete={modo === 'login' ? 'username' : 'email'} placeholder="tu@correo.com"
              value={email} onChange={(ev) => setEmail(ev.target.value)} required aria-invalid={error ? true : undefined} />

            <CampoPw id="login-pw" etiqueta="Contraseña" valor={password} onCambio={setPassword} invalido={Boolean(error)}
              placeholder={modo === 'login' ? 'Tu contraseña' : 'Mínimo 6 caracteres'}
              autoComplete={modo === 'login' ? 'current-password' : 'new-password'} minLength={modo === 'registro' ? 6 : undefined} />

            {modo === 'registro' && (
              <CampoPw id="login-pw2" etiqueta="Repite la contraseña" valor={confirmar} onCambio={setConfirmar} invalido={Boolean(error)}
                placeholder="Repite la contraseña" autoComplete="new-password" minLength={6} />
            )}

            <div className="login-fila">
              {modo === 'login' && (
                <div>
                  <label htmlFor="login-broker">Broker</label>
                  <select id="login-broker" value={broker} onChange={(ev) => cambiarBroker(ev.target.value as BrokerId)}>
                    {BROKERS_LOGIN.map((b) => {
                      const i = infoBroker(b.id);
                      return <option key={b.id} value={b.id}>{!i ? b.nombre : `${b.nombre} · ${i.configurado ? i.modo : 'sin llaves'}`}</option>;
                    })}
                  </select>
                </div>
              )}
              <div>
                <label htmlFor="login-bd">Base de datos</label>
                <select id="login-bd" value={bd} onChange={(ev) => guardarBase(ev.target.value as BaseId)}>
                  {BASES.map((b) => <option key={b.id} value={b.id}>{b.nombre}</option>)}
                </select>
              </div>
            </div>
            {modo === 'login' && elegido && !elegido.configurado && (
              <p className="login-aviso">Este broker no tiene llaves en el servidor{elegido.falta ? `: falta ${elegido.falta}` : ''}.</p>
            )}

            <button type="submit" className="login-entrar" disabled={enviando}>
              {modo === 'login' ? (enviando ? 'Entrando…' : 'Entrar') : (enviando ? 'Creando…' : 'Crear cuenta')}
            </button>
          </form>

          <p className="login-cambio">
            {modo === 'login' ? '¿No tienes cuenta? ' : '¿Ya tienes cuenta? '}
            <button type="button" className="login-enlace" onClick={() => cambiarModo(modo === 'login' ? 'registro' : 'login')}>
              {modo === 'login' ? 'Crear cuenta' : 'Iniciar sesión'}
            </button>
          </p>
        </div>
      </main>
    </div>
  );
}
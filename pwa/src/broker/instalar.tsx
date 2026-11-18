// FIC: Panel flotante (abajo a la derecha) para TODA la PWA, sin tocar las páginas:
//   1) Envuelve window.fetch: a cada petición a la API le agrega
//        x-broker   → broker elegido (alpaca | webull | ibkr). Excepción: /seguimiento va SIN x-broker, porque una
//                     orden ya mandada se consulta en el broker donde se abrió.
//        x-database → base de datos elegida (supabase | mongo). La usan POST /auth (iniciar sesión), POST /registro
//                     y /usuarios. Si la petición ya trae la cabecera, no se cambia.
//   2) Dibuja el panel: combo Broker, combo Base de datos y botón Registrarse (abre un formulario). El panel solo se muestra sin sesión (en el login).
//      Cambiar de broker recarga la página (todas las pantallas vuelven a pedir sus datos con el broker nuevo).
//      Cambiar de base NO recarga: aplica desde el siguiente inicio de sesión o registro.
// Se activa con UNA línea al inicio de main.tsx:  import './broker/instalar';
// FIC: Floating panel: broker switch, database switch (Supabase/Mongo) and sign-up form.
import { useEffect, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { BROKERS, guardarBroker, leerBroker, type BrokerId } from './broker';

const API: string = (import.meta.env.VITE_API_URL as string | undefined) || '/api/v2';
const broker: BrokerId = leerBroker();

// ---------- Base de datos elegida (Supabase por defecto) ----------
type BaseId = 'supabase' | 'mongo';
const BASES: { id: BaseId; nombre: string }[] = [{ id: 'supabase', nombre: 'Supabase' }, { id: 'mongo', nombre: 'MongoDB' }];
const CLAVE_BD = 'balines.bd';
const leerBase = (): BaseId => { try { return localStorage.getItem(CLAVE_BD) === 'mongo' ? 'mongo' : 'supabase'; } catch { return 'supabase'; } };
let base: BaseId = leerBase();
const guardarBase = (id: BaseId) => { base = id; try { localStorage.setItem(CLAVE_BD, id); } catch { /* dura lo que la pestaña */ } };

// Misma sesión que usa la PWA para POST /auth (sessionStorage 'balines.sesion' + evento 'balines:sesion')
const guardarSesion = (s: { token: string; usuario: { id: string; nombre: string; email: string } }) => {
  try {
    const exp = JSON.parse(atob(s.token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).exp as number;
    sessionStorage.setItem('balines.sesion', JSON.stringify({ token: s.token, usuario: s.usuario, expira_en: new Date(exp * 1000).toISOString() }));
    window.dispatchEvent(new Event('balines:sesion'));
  } catch { /* si no se puede guardar, la persona inicia sesión a mano */ }
};

const urlDe = (input: RequestInfo | URL): string =>
  typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
const esDeLaApi = (url: string) => url.startsWith(API) || url.includes('/api/v2/') || url.endsWith('/api/v2');
const esSeguimiento = (url: string) => /\/seguimiento(\?|$)/.test(url);

interface VentanaConPanel extends Window { __brokerInstalado?: boolean }
const w = window as VentanaConPanel;

if (!w.__brokerInstalado) {
  w.__brokerInstalado = true;

  // ---------- 1) Cabeceras x-broker y x-database ----------
  const fetchOriginal = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = urlDe(input);
    if (!esDeLaApi(url)) return fetchOriginal(input, init);
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    if (!esSeguimiento(url) && !headers.has('x-broker')) headers.set('x-broker', broker);
    if (!headers.has('x-database')) headers.set('x-database', base);
    if (input instanceof Request) return fetchOriginal(new Request(input, { ...init, headers }));
    return fetchOriginal(input, { ...init, headers });
  };

  // ---------- 2) Panel ----------
  const estilo = document.createElement('style');
  estilo.textContent = `
#panel-balines { position: fixed; right: 14px; bottom: 14px; z-index: 9999; font: 600 11px var(--font-mono, ui-monospace, monospace); }
#panel-balines .barra { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 6px 10px; border-radius: 6px;
  background: var(--panel, #11161d); border: 1px solid rgba(76,155,232,.45); box-shadow: 0 4px 16px rgba(0,0,0,.35);
  letter-spacing: .03em; text-transform: uppercase; color: var(--muted, #9aa4b2); max-width: calc(100vw - 28px); }
#panel-balines label { display: inline-flex; align-items: center; gap: 6px; }
#panel-balines select, #panel-balines input { height: 26px; padding: 0 6px; border-radius: 3px; border: 1px solid rgba(76,155,232,.45);
  background: var(--accent-soft, #13253a); color: var(--text-strong, #e8edf3); font: 600 11.5px var(--font-mono, ui-monospace, monospace); }
#panel-balines select { cursor: pointer; }
#panel-balines button { height: 26px; padding: 0 10px; border-radius: 3px; border: 1px solid #2fbf71; background: rgba(47,191,113,.15);
  color: #8ff0b8; font: 700 11px var(--font-mono, ui-monospace, monospace); text-transform: uppercase; cursor: pointer; }
#panel-balines button.sec { border-color: rgba(154,164,178,.5); background: transparent; color: var(--muted, #9aa4b2); }
#panel-balines button:disabled { opacity: .55; cursor: wait; }
#panel-balines .aviso { color: #f0b429; }
#panel-balines form { margin-bottom: 8px; padding: 12px; border-radius: 6px; width: 290px; max-width: calc(100vw - 28px);
  background: var(--panel, #11161d); border: 1px solid rgba(76,155,232,.45); box-shadow: 0 6px 24px rgba(0,0,0,.45); color: var(--text, #c9d1db); }
#panel-balines form h3 { margin: 0 0 10px; font-size: 13px; text-transform: uppercase; letter-spacing: .04em; color: var(--text-strong, #e8edf3); }
#panel-balines form label { display: flex; flex-direction: column; align-items: stretch; gap: 3px; margin-bottom: 8px; text-transform: uppercase; color: var(--muted, #9aa4b2); }
#panel-balines form input, #panel-balines form select { height: 30px; text-transform: none; }
#panel-balines form .acciones { display: flex; gap: 8px; justify-content: flex-end; margin-top: 4px; }
#panel-balines .msg { margin: 6px 0; font-weight: 600; text-transform: none; line-height: 1.35; }
#panel-balines .msg.ok { color: #8ff0b8; } #panel-balines .msg.err { color: #ff8a8a; }
@media (max-width: 520px) { #panel-balines { right: 8px; bottom: 8px; } }`;
  document.head.appendChild(estilo);

  const host = document.createElement('div');
  host.id = 'panel-balines';
  document.body.appendChild(host);
  createRoot(host).render(<Panel />);
}

interface EstadoBroker { id: BrokerId; configurado: boolean; modo: string; falta: string | null }

// ¿Hay una sesión iniciada? (misma clave que usa la PWA). El panel completo (broker, base y registro) solo se muestra sin sesión, o sea en el login.
const haySesion = (): boolean => {
  try {
    const s = JSON.parse(sessionStorage.getItem('balines.sesion') ?? 'null');
    return Boolean(s?.token) && (!s.expira_en || Date.parse(s.expira_en) > Date.now());
  } catch { return false; }
};

function Panel() {
  const [estado, setEstado] = useState<EstadoBroker[] | null>(null);
  const [bd, setBd] = useState<BaseId>(base);
  const [registro, setRegistro] = useState(false);
  const [conSesion, setConSesion] = useState<boolean>(haySesion);

  // El panel solo va en la pantalla de login (.login). Como invitado o con sesión, se esconde para no taparle nada a
  // la app (el broker se cambia en la barra de arriba).
  const [enLogin, setEnLogin] = useState<boolean>(() => Boolean(document.querySelector('.login')));
  useEffect(() => {
    const leer = () => { const h = haySesion(); setConSesion(h); if (h) setRegistro(false); };
    window.addEventListener('balines:sesion', leer);
    const obs = new MutationObserver(() => setEnLogin(Boolean(document.querySelector('.login'))));
    const raiz = document.getElementById('root');
    if (raiz) obs.observe(raiz, { childList: true, subtree: false });
    setEnLogin(Boolean(document.querySelector('.login')));
    return () => { window.removeEventListener('balines:sesion', leer); obs.disconnect(); };
  }, []);

  useEffect(() => {
    const ac = new AbortController();
    // GET /brokers dice cuáles están listos (con llaves o simulado). Si el backend no responde, el panel funciona igual.
    fetch(`${API}/brokers`, { signal: ac.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => setEstado(j?.data?.brokers ?? null))
      .catch(() => setEstado(null));
    return () => ac.abort();
  }, []);

  const info = (id: BrokerId) => estado?.find((b) => b.id === id);
  const elegido = info(broker);
  const sinLlaves = Boolean(elegido && !elegido.configurado);

  const cambiarBroker = (id: BrokerId) => {
    if (id === broker) return;
    if (!guardarBroker(id)) return;
    window.location.reload();
  };
  const cambiarBase = (id: BaseId) => { guardarBase(id); setBd(id); };

  // Con sesión iniciada el panel no se muestra: el broker se cambia desde la barra de arriba y la base y el registro son del login.
  if (conSesion || !enLogin) return null;

  return (
    <>
      {registro && <Registro bd={bd} onBase={cambiarBase} onCerrar={() => setRegistro(false)} />}
      <div className="barra">
        <label title={sinLlaves ? `Falta en el .env del servidor: ${elegido?.falta}` : 'Broker para precios, recomendaciones y órdenes nuevas'}>
          Broker
          <select value={broker} aria-label="Broker" onChange={(e) => cambiarBroker(e.target.value as BrokerId)}>
            {BROKERS.map((b) => {
              const i = info(b.id);
              return <option key={b.id} value={b.id}>{!i ? b.nombre : `${b.nombre} · ${i.configurado ? i.modo : 'sin llaves'}`}</option>;
            })}
          </select>
        </label>
        {sinLlaves && <span className="aviso">sin llaves</span>}
        <label title="Base de datos para iniciar sesión y registrarse">
          BD
          <select value={bd} aria-label="Base de datos" onChange={(e) => cambiarBase(e.target.value as BaseId)}>
            {BASES.map((b) => <option key={b.id} value={b.id}>{b.nombre}</option>)}
          </select>
        </label>
        <button type="button" onClick={() => setRegistro((v) => !v)}>{registro ? 'Cerrar' : 'Registrarse'}</button>
      </div>
    </>
  );
}

function Registro({ bd, onBase, onCerrar }: { bd: BaseId; onBase: (b: BaseId) => void; onCerrar: () => void }) {
  const [nombre, setNombre] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmar, setConfirmar] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'err'; texto: string } | null>(null);

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    setMsg(null);
    if (password !== confirmar) { setMsg({ tipo: 'err', texto: 'Las contraseñas no coinciden.' }); return; }
    setEnviando(true);
    try {
      const r = await fetch(`${API}/registro`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-database': bd },
        body: JSON.stringify({ nombre, email, password }),
      });
      const j = await r.json().catch(() => null);
      if (!r.ok) throw new Error(j?.message ?? `El servidor respondió ${r.status}.`);
      guardarSesion(j.data);
      setMsg({ tipo: 'ok', texto: `${j.message} Sesión iniciada como ${j.data.usuario.email}.` });
      setPassword(''); setConfirmar('');
    } catch (error) {
      const texto = (error as Error).message;
      setMsg({ tipo: 'err', texto: /Failed to fetch|NetworkError/i.test(texto) ? 'No hay conexión con el backend: ¿está corriendo "npm run dev" en la raíz?' : texto });
    } finally {
      setEnviando(false);
    }
  };

  return (
    <form onSubmit={enviar} aria-label="Crear cuenta">
      <h3>Crear cuenta</h3>
      <label>Base de datos
        <select value={bd} onChange={(e) => onBase(e.target.value as BaseId)}>
          {BASES.map((b) => <option key={b.id} value={b.id}>{b.nombre}</option>)}
        </select>
      </label>
      <label>Nombre<input value={nombre} onChange={(e) => setNombre(e.target.value)} required minLength={2} autoComplete="name" /></label>
      <label>Correo<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" /></label>
      <label>Contraseña<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6} autoComplete="new-password" /></label>
      <label>Repite la contraseña<input type="password" value={confirmar} onChange={(e) => setConfirmar(e.target.value)} required minLength={6} autoComplete="new-password" /></label>
      {msg && <p className={`msg ${msg.tipo}`} role={msg.tipo === 'err' ? 'alert' : 'status'}>{msg.texto}</p>}
      <div className="acciones">
        <button type="button" className="sec" onClick={onCerrar}>Cancelar</button>
        <button type="submit" disabled={enviando}>{enviando ? 'Creando…' : 'Crear cuenta'}</button>
      </div>
    </form>
  );
}

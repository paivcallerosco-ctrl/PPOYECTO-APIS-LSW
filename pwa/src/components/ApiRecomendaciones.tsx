// FIC: Recomendaciones REALES del backend (GET /recomendaciones) en sus 3 modos, con inicio de sesión (POST /auth)
// y el flujo semiautomático: elegir → revisar → guardar en BORRADOR → (confirmar) → ejecutar en Alpaca paper.
// FIC: Real backend recommendations (3 modes), login, and the save → confirm → execute flow.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { StrategyId } from '../types/screener';
import { ESTRATEGIAS, colorEstrategia, nombreEstrategia } from '../lib/strategies';
import { n0, n2 } from '../lib/format';
import { PERFILES } from '../lib/mockData';
import {
  cerrarSesion, EVENTO_SESION, ejecutarPosicion, eliminarPosicion, ErrorApi, getRecomendaciones, guardarPosicion, iniciarSesion, leerSesion,
  puedeEjecutar, type EmpresaRecomendada, type RespuestaRecomendaciones, type Sesion,
} from '../services/screenerApi';

type ModoApi = 'LIBRE' | 'ESTRATEGIA' | 'EMPRESA';

interface Fila {
  estrategia: StrategyId;
  e: EmpresaRecomendada;
  efecto?: string | null;
}

interface Props {
  ticker: string;
  onVerEnGrafica?: (ticker: string, estrategia: StrategyId) => void;
}

const IDS: StrategyId[] = ['pmcc', 'wheel', 'ratio_backspread', 'gamma_scalping'];

/** Sesión actual; se actualiza al entrar, salir o cuando vence el token. */
const useSesion = () => {
  const [sesion, setSesion] = useState<Sesion | null>(leerSesion);
  useEffect(() => {
    const leer = () => setSesion(leerSesion());
    window.addEventListener(EVENTO_SESION, leer);
    const t = setInterval(leer, 30_000);
    return () => { window.removeEventListener(EVENTO_SESION, leer); clearInterval(t); };
  }, []);
  return sesion;
};

const fecha = (iso?: string) => (iso ? String(iso).slice(0, 10) : '—');
const num = (x: unknown, f = n2) => (typeof x === 'number' && Number.isFinite(x) ? f(x) : '—');

/** Resumen corto del contrato sugerido, igual para las 4 estrategias. */
export const contratoTxt = (estrategia: StrategyId, e: EmpresaRecomendada): string => {
  const b = e.body_para_guardar ?? {};
  const c = e.contrato ?? {};
  switch (estrategia) {
    case 'pmcc':
      return `+C ${c.leaps?.strike ?? b.k_leaps} (${fecha(c.leaps?.vencimiento ?? b.fecha_leaps)})  −C ${c.corto?.strike ?? b.k_short} (${fecha(c.corto?.vencimiento ?? b.fecha_short)})`;
    case 'wheel':
      return `−P ${b.strike ?? e.strike} · vence ${fecha(b.fecha_vencimiento ?? e.fecha_vencimiento)} · prima ${num(b.prima_cobrada ?? e.prima_sugerida)}`;
    case 'ratio_backspread': {
      const tipo = String(b.tipo ?? 'CALL')[0];
      const corto = b.ratio?.corto ?? 1;
      const largo = b.ratio?.largo ?? 2;
      const back = String(b.variante ?? e.variante).toUpperCase() === 'BACKSPREAD';
      return back
        ? `${b.variante}: −${corto}${tipo} ${b.k1}  +${largo}${tipo} ${b.k2} · vence ${fecha(b.mercado?.fecha_vencimiento)}`
        : `${b.variante ?? 'RATIO'}: +${corto}${tipo} ${b.k1}  −${largo}${tipo} ${b.k2} · vence ${fecha(b.mercado?.fecha_vencimiento)}`;
    }
    case 'gamma_scalping':
      return `${c.estructura ?? b.estructura} ${c.strike ?? b.strike} · vence ${fecha(c.vencimiento ?? b.fecha_vencimiento)} · ${b.cantidad_contratos ?? 1} contrato(s)`;
    default:
      return '—';
  }
};

/** Dinero por contrato: débito (negativo) o crédito (positivo), cuando el backend lo da. */
const dineroTxt = (estrategia: StrategyId, e: EmpresaRecomendada): string => {
  const c = e.contrato ?? {};
  if (estrategia === 'pmcc' || estrategia === 'gamma_scalping') return c.debito_por_contrato != null ? `débito $${n0(c.debito_por_contrato)}` : '—';
  if (estrategia === 'wheel') return e.prima_sugerida != null ? `crédito $${n0(e.prima_sugerida * 100)}` : '—';
  return e.iv != null ? `IV ${n2(e.iv)}% · HV20 ${n2(e.hv_20d)}%` : '—';
};

const filasDe = (r: RespuestaRecomendaciones | null): Fila[] => {
  if (!r) return [];
  if (r.modo === 'EMPRESA') {
    return (r.estrategias_aptas ?? []).flatMap((a) => a.detalle.map((e) => ({ estrategia: a.estrategia, e, efecto: a.noticias?.motivo ?? null })));
  }
  return IDS.flatMap((id) => (r[id]?.empresas ?? []).map((e) => ({ estrategia: id, e })));
};

export default function ApiRecomendaciones({ ticker, onVerEnGrafica }: Props) {
  const [modo, setModo] = useState<ModoApi>('EMPRESA');
  const [estrategia, setEstrategia] = useState<StrategyId>('pmcc');
  const [tk, setTk] = useState(ticker);
  const [datos, setDatos] = useState<RespuestaRecomendaciones | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sel, setSel] = useState<Fila | null>(null);
  const control = useRef<AbortController | null>(null);

  useEffect(() => setTk(ticker), [ticker]);

  const cargar = useCallback(async (refrescar = false) => {
    control.current?.abort();
    const ac = new AbortController();
    control.current = ac;
    setCargando(true);
    setError(null);
    try {
      const params = modo === 'EMPRESA' ? { ticker: tk.trim().toUpperCase() } : modo === 'ESTRATEGIA' ? { estrategia } : {};
      const r = await getRecomendaciones({ ...params, refrescar }, ac.signal);
      setDatos(r);
      setSel(null);
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError((e as Error).message);
    } finally {
      if (control.current === ac) setCargando(false);
    }
  }, [modo, estrategia, tk]);

  useEffect(() => { cargar(); return () => control.current?.abort(); }, [modo, estrategia]); // eslint-disable-line react-hooks/exhaustive-deps

  const filas = filasDe(datos);

  return (
    <section className="panel api" aria-label="Recomendaciones reales del backend">
      <div className="panel-h" style={{ flexWrap: 'wrap' }}>
        <h2>Recomendaciones reales</h2>
        <span className="tag ok">API · Alpaca</span>
        <div className="seg" role="radiogroup" aria-label="Modo de la API">
          {(['LIBRE', 'ESTRATEGIA', 'EMPRESA'] as ModoApi[]).map((m) => (
            <button key={m} type="button" role="radio" aria-checked={modo === m} className={modo === m ? 'on' : ''} onClick={() => setModo(m)}>
              {m === 'LIBRE' ? 'Libre' : m === 'ESTRATEGIA' ? 'Por estrategia' : 'Por empresa'}
            </button>
          ))}
        </div>
        {modo === 'ESTRATEGIA' && (
          <label className="ctl muted" style={{ fontSize: 12 }}>Estrategia
            <select value={estrategia} onChange={(e) => setEstrategia(e.target.value as StrategyId)}>
              {ESTRATEGIAS.map((e) => <option key={e.id} value={e.id}>{e.nombre}</option>)}
            </select>
          </label>
        )}
        {modo === 'EMPRESA' && (
          <form className="api-tk" onSubmit={(e) => { e.preventDefault(); cargar(); }}>
            <input value={tk} onChange={(e) => setTk(e.target.value.toUpperCase())} aria-label="Ticker para la API" placeholder="AAPL" maxLength={10} />
            <button type="submit" className="ghost">Buscar</button>
          </form>
        )}
        <span className="sp" />
        <button type="button" className="ghost" onClick={() => cargar(true)} disabled={cargando}>{cargando ? 'Calculando…' : 'Actualizar'}</button>
        <SesionBox />
      </div>

      {error && <p className="api-msg err" role="alert">{error}</p>}
      {datos && !error && <Encabezado r={datos} />}

      <div className="scroll-x">
        <table className="tbl">
          <thead>
            <tr>
              <th>Estrategia</th>
              <th>Empresa</th>
              <th>Contrato sugerido</th>
              <th className="r">Dinero / contrato</th>
              <th className="r">Puntaje</th>
              <th>Por qué</th>
            </tr>
          </thead>
          <tbody>
            {cargando && !filas.length && <tr><td colSpan={6} className="muted">Pidiendo datos a la API… (la primera vez puede tardar unos segundos)</td></tr>}
            {!cargando && !error && !filas.length && <tr><td colSpan={6} className="muted">Ninguna estrategia salió apta con estos datos.</td></tr>}
            {filas.map((f) => {
              const elegida = sel?.estrategia === f.estrategia && sel.e.ticker === f.e.ticker && sel.e === f.e;
              return (
                <tr key={`${f.estrategia}-${f.e.ticker}-${contratoTxt(f.estrategia, f.e)}`} className={`click ${elegida ? 'sel' : ''}`}
                  tabIndex={0} onClick={() => setSel(f)} onKeyDown={(ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); setSel(f); } }}>
                  <td style={{ color: colorEstrategia(f.estrategia), whiteSpace: 'nowrap' }}>{nombreEstrategia(f.estrategia)}</td>
                  <td className="num"><b>{f.e.ticker}</b> <span className="muted">{num(f.e.precio ?? f.e.spot)}</span></td>
                  <td className="num" style={{ whiteSpace: 'nowrap' }}>{contratoTxt(f.estrategia, f.e)}</td>
                  <td className="num r" style={{ whiteSpace: 'nowrap' }}>{dineroTxt(f.estrategia, f.e)}</td>
                  <td className="num r">{f.e.puntaje != null ? n2(f.e.puntaje) : '—'}</td>
                  <td className="api-motivo">{f.e.motivo ?? '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {datos?.modo === 'EMPRESA' && (datos.estrategias_no_aptas ?? []).length > 0 && (
        <details className="api-noaptas">
          <summary>Por qué no salen las demás ({datos.estrategias_no_aptas!.length})</summary>
          <ul>
            {datos.estrategias_no_aptas!.map((n) => (
              <li key={n.estrategia}><b style={{ color: colorEstrategia(n.estrategia) }}>{nombreEstrategia(n.estrategia)}:</b> {n.motivos.join(' · ')}</li>
            ))}
          </ul>
        </details>
      )}

      {sel && <Operar key={`${sel.estrategia}-${sel.e.ticker}`} fila={sel} onVerEnGrafica={onVerEnGrafica} onCerrar={() => setSel(null)} />}
    </section>
  );
}

function Encabezado({ r }: { r: RespuestaRecomendaciones }) {
  return (
    <div className="api-head muted">
      {r.modo === 'EMPRESA' && r.precio != null && <span><b className="num">{r.ticker}</b> {n2(r.precio)}</span>}
      {r.tecnico && <span>Técnico: <b>{r.tecnico.sesgo}</b> ({n2(r.tecnico.puntaje)})</span>}
      {r.noticias && <span>Noticias: <b>{r.noticias.nivel}</b>, tono {r.noticias.tono.toLowerCase()}</span>}
      {r.poder_compra != null && <span>Poder de compra paper: <b className="num">${n0(r.poder_compra)}</b></span>}
      <span>{r.mercado_abierto ? 'Mercado abierto' : 'Mercado cerrado (las órdenes se llenan de 9:30 a 16:00 NY)'}</span>
      <span>Actualizado {new Date(r.actualizado_en).toLocaleTimeString()}</span>
    </div>
  );
}

/** Inicio de sesión con POST /auth. El token vive solo en esta pestaña (sessionStorage). */
function SesionBox() {
  const sesion = useSesion();
  const [abierto, setAbierto] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  if (sesion) {
    return (
      <span className="api-sesion">
        <span className="tag ok" title={`Token válido hasta ${new Date(sesion.expira_en).toLocaleString()}`}>{sesion.usuario.nombre || sesion.usuario.email}</span>
        <button type="button" className="ghost" onClick={cerrarSesion}>Salir</button>
      </span>
    );
  }

  return (
    <span className="api-sesion">
      <button type="button" className="ghost" aria-expanded={abierto} onClick={() => setAbierto((x) => !x)}>Iniciar sesión</button>
      {abierto && (
        <form className="api-login" onSubmit={async (e) => {
          e.preventDefault();
          setEnviando(true);
          setError(null);
          try {
            await iniciarSesion(email, password);
            setAbierto(false);
            setPassword('');
          } catch (err) {
            setError((err as Error).message);
          } finally {
            setEnviando(false);
          }
        }}>
          <label>Email<input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
          <label>Password<input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
          {error && <p className="api-msg err" role="alert">{error}</p>}
          <button type="submit" className="buy" disabled={enviando}>{enviando ? 'Entrando…' : 'Entrar'}</button>
          <p className="muted" style={{ fontSize: 11, margin: 0 }}>Necesario para guardar y ejecutar. Ver la lista no lo pide.</p>
        </form>
      )}
    </span>
  );
}

/** Revisar → guardar en BORRADOR → confirmar → ejecutar en Alpaca paper. */
function Operar({ fila, onCerrar, onVerEnGrafica }: { fila: Fila; onCerrar: () => void; onVerEnGrafica?: Props['onVerEnGrafica'] }) {
  const { estrategia, e } = fila;
  const [revisado, setRevisado] = useState(false);
  const [guardada, setGuardada] = useState<string | null>(null);
  const [ejecutada, setEjecutada] = useState<Record<string, unknown> | null>(null);
  const [ocupado, setOcupado] = useState<null | 'guardar' | 'ejecutar' | 'eliminar'>(null);
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'err'; texto: string } | null>(null);
  const sesion = useSesion();
  const caja = useRef<HTMLDivElement>(null);

  // En modo Libre la lista es larga: lleva la vista al panel para que se vea lo que se eligió.
  useEffect(() => { caja.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, []);

  const correr = async (paso: 'guardar' | 'ejecutar' | 'eliminar', fn: () => Promise<void>) => {
    setOcupado(paso);
    setMsg(null);
    try {
      await fn();
    } catch (err) {
      const status = err instanceof ErrorApi ? err.status : 0;
      setMsg({ tipo: 'err', texto: status === 401 ? 'Tu sesión no es válida o venció: inicia sesión otra vez.' : (err as Error).message });
    } finally {
      setOcupado(null);
    }
  };

  return (
    <div ref={caja} className="api-operar" style={{ borderLeftColor: colorEstrategia(estrategia) }}>
      <div className="panel-h">
        <h2>{nombreEstrategia(estrategia)} · {e.ticker}</h2>
        <span className="sp" />
        {onVerEnGrafica && PERFILES.some((p) => p.ticker === e.ticker) && <button type="button" className="ghost" onClick={() => onVerEnGrafica(e.ticker, estrategia)}>Ver en la gráfica (demo)</button>}
        <button type="button" className="ghost" onClick={onCerrar} aria-label="Cerrar">✕</button>
      </div>
      <p className="num" style={{ margin: '4px 0' }}>{contratoTxt(estrategia, e)}</p>
      {e.monte_carlo?.probabilidad_ganancia != null && (
        <p className="muted" style={{ margin: '4px 0' }}>Monte Carlo: {(e.monte_carlo.probabilidad_ganancia * 100).toFixed(1)}% de probabilidad de ganancia. {e.monte_carlo.descripcion}</p>
      )}
      {fila.efecto && <p className="muted" style={{ margin: '4px 0' }}>Noticias: {fila.efecto}</p>}

      <details>
        <summary className="muted">Lo que se va a mandar (body_para_guardar)</summary>
        <pre className="json">{JSON.stringify(e.body_para_guardar, null, 2)}</pre>
      </details>

      {!sesion && <p className="api-msg warn">Para guardar o ejecutar primero inicia sesión (botón arriba a la derecha).</p>}

      <label className="api-check">
        <input type="checkbox" checked={revisado} onChange={(ev) => setRevisado(ev.target.checked)} />
        Revisé strikes, vencimientos y primas
      </label>

      <div className="api-botones">
        {!guardada && (
          <button type="button" className="buy" disabled={!revisado || !sesion || !e.body_para_guardar || ocupado !== null}
            onClick={() => correr('guardar', async () => {
              const r = await guardarPosicion(estrategia, e.body_para_guardar);
              setGuardada(r.id);
              setMsg({ tipo: 'ok', texto: `Guardada en BORRADOR${r.id ? ` (id ${r.id})` : ''}. Todavía no se manda ninguna orden.` });
            })}>
            {ocupado === 'guardar' ? 'Guardando…' : '1. Guardar en BORRADOR'}
          </button>
        )}
        {guardada && puedeEjecutar(estrategia) && !ejecutada && (
          <button type="button" className="buy" disabled={ocupado !== null}
            onClick={() => {
              if (!window.confirm(`¿Mandar la orden de ${nombreEstrategia(estrategia)} ${e.ticker} a Alpaca PAPER?`)) return;
              correr('ejecutar', async () => {
                const r = await ejecutarPosicion(estrategia, guardada);
                setEjecutada(r);
                setMsg({ tipo: 'ok', texto: 'Orden enviada a Alpaca paper. Revisa su estado en /seguimiento o en Alpaca.' });
              });
            }}>
            {ocupado === 'ejecutar' ? 'Enviando…' : '2. Iniciar operación (Alpaca paper)'}
          </button>
        )}
        {guardada && !puedeEjecutar(estrategia) && (
          <span className="api-msg warn">Gamma Scalping no tiene /ejecutar en el backend: la posición queda guardada y se ajusta con /:id/ajustar.</span>
        )}
        {guardada && !ejecutada && (
          <button type="button" className="ghost" disabled={ocupado !== null}
            onClick={() => correr('eliminar', async () => {
              await eliminarPosicion(estrategia, guardada);
              setGuardada(null);
              setRevisado(false);
              setMsg({ tipo: 'ok', texto: 'Borrador eliminado.' });
            })}>
            {ocupado === 'eliminar' ? 'Eliminando…' : 'Eliminar borrador'}
          </button>
        )}
      </div>

      {msg && <p className={`api-msg ${msg.tipo}`} role="status">{msg.texto}</p>}
      {ejecutada && <pre className="json">{JSON.stringify(ejecutada, null, 2)}</pre>}
    </div>
  );
}

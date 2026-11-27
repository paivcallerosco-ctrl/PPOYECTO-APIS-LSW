// FIC: Servicios HTTP hacia el backend del equipo (Express, puerto 3020). Solo fetch nativo, AbortSignal opcional,
// 2 reintentos en 5xx/429 (backoff 1 s / 2 s). Las rutas que guardan o mandan órdenes llevan el token de POST /auth.
// FIC: HTTP services to the team backend (native fetch, optional AbortSignal, retry on 5xx/429, Bearer token).
import { esperarAbortable } from '../lib/esperarAbortable';
import { mapaConRespaldo } from '../lib/mapaConRespaldo';
import type { VelaIntradia } from '../lib/intradia';
import { DIAS_MAX_CONTRATO, type VencimientoReal } from '../lib/vencimientosPanel';
import type { ActividadOpciones, CalendarioEmpresa, Contrato, Financiero, IvReal, Noticia, PerfilEmpresa, StrategyId, Vela } from '../types/screener';

// En desarrollo Vite redirige /api al backend (ver vite.config.ts), así no hay problemas de CORS.
export const API_URL: string = (import.meta.env.VITE_API_URL as string | undefined) || '/api/v2';

interface Respuesta<T> {
  message: string;
  data: T;
  success: boolean;
}

export class ErrorApi extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

// ---- Sesión (token JWT de POST /auth) ----
const CLAVE_SESION = 'balines.sesion';

export interface Sesion {
  token: string;
  expira_en: string;
  usuario: { id: string; nombre: string; email: string };
}

export const leerSesion = (): Sesion | null => {
  try {
    const s = JSON.parse(sessionStorage.getItem(CLAVE_SESION) ?? 'null') as Sesion | null;
    if (!s || new Date(s.expira_en).getTime() <= Date.now()) return null;
    return s;
  } catch {
    return null;
  }
};

const guardarSesion = (s: Sesion | null) => {
  try {
    if (s) sessionStorage.setItem(CLAVE_SESION, JSON.stringify(s));
    else sessionStorage.removeItem(CLAVE_SESION);
  } catch { /* sin almacenamiento: la sesión dura lo que la pestaña */ }
  window.dispatchEvent(new Event(EVENTO_SESION));
};

/** Avisa a todos los componentes cuando se inicia o cierra sesión. */
export const EVENTO_SESION = 'balines:sesion';


// Límite de peticiones por minuto que la pantalla se pone a sí misma, por debajo del del servidor (src/app.js):
//   - LECTURAS (GET): el servidor acepta 1200 por minuto → la pantalla se queda en 1000. Antes eran 110 (el servidor
//     aceptaba 150 en total) y abrir Mercado pide ~170: la pantalla se quedaba ~1 minuto esperando su propio turno
//     aunque el servidor ya tuviera todo en memoria. Lo que sí se cuida es el límite de Alpaca, y eso lo hace el
//     backend (services/brokers/alpacaLimitador.js) con su fila y su memoria.
//   - ESCRITURAS (login, guardar, órdenes): el servidor acepta 150 → la pantalla se queda en 110, como antes.
// Si ya se usaron, la siguiente petición espera su turno (no se pierde).
const LIMITE_POR_MINUTO = { lectura: 1000, escritura: 110 };
const marcas: Record<'lectura' | 'escritura', number[]> = { lectura: [], escritura: [] };
const turno = async (signal?: AbortSignal, tipo: 'lectura' | 'escritura' = 'lectura') => {
  const lista = marcas[tipo];
  for (;;) {
    if (signal?.aborted) throw new DOMException('Solicitud cancelada', 'AbortError');
    const ahora = Date.now();
    while (lista.length && ahora - lista[0] >= 60_000) lista.shift();
    if (lista.length < LIMITE_POR_MINUTO[tipo]) { lista.push(ahora); return; }
    await esperarAbortable(60_000 - (ahora - lista[0]) + 50, signal);
  }
};

// Una lectura (GET) que tarda más de esto se corta con un mensaje claro, para que la pantalla no se quede
// "Cargando..." para siempre. Las escrituras (guardar, mandar órdenes) nunca se cortan: cortarlas a medias podría
// hacer que se manden dos veces. El recomendador y el mapa calculan mucho y pasan su propio límite (0 = sin límite).
const LIMITE_LECTURA_MS = 40_000;

/** Señal que se cancela con la del llamador o al pasar `ms` (lo que pase primero). */
const conLimite = (signal: AbortSignal | null | undefined, ms: number): { signal?: AbortSignal; limpiar: () => void } => {
  if (ms <= 0) return { signal: signal ?? undefined, limpiar: () => {} };
  const ctrl = new AbortController();
  const reloj = setTimeout(() => ctrl.abort(new DOMException('limite', 'TimeoutError')), ms);
  const seguir = () => ctrl.abort(signal?.reason);
  if (signal?.aborted) seguir(); else signal?.addEventListener('abort', seguir, { once: true });
  return { signal: ctrl.signal, limpiar: () => { clearTimeout(reloj); signal?.removeEventListener('abort', seguir); } };
};

export const fetchConReintento = async <T,>(ruta: string, init: RequestInit = {}, intentos = 2, limiteMs = LIMITE_LECTURA_MS): Promise<T> => {
  const sesion = leerSesion();
  const esLectura = !init.method || init.method.toUpperCase() === 'GET';
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ...((init.headers as Record<string, string>) ?? {}) };
  if (sesion && !headers.Authorization) headers.Authorization = `Bearer ${sesion.token}`;

  for (let k = 0; ; k++) {
    let res: Response;
    let limite = conLimite(init.signal, 0);
    try {
      await turno(init.signal ?? undefined, esLectura ? 'lectura' : 'escritura');
      // El límite de 40 s cuenta desde que la petición sale (no mientras espera su turno por el límite por minuto)
      limite = conLimite(init.signal, esLectura ? limiteMs : 0);
      res = await fetch(`${API_URL}${ruta}`, { ...init, headers, signal: limite.signal });
    } catch (error) {
      limite.limpiar();
      // Se pasó del límite (y no fue el llamador quien canceló)
      if (limite.signal?.aborted && !init.signal?.aborted) {
        throw new ErrorApi(`La API no respondió en ${limiteMs / 1000} s (${ruta.split('?')[0]}). Revisa que "npm run dev" siga corriendo y abre /api/v2/health.`, 0);
      }
      if ((error as Error).name === 'AbortError') throw error;
      throw new ErrorApi('No hay conexión con la API. ¿Está corriendo "npm run dev" en la carpeta del backend?', 0);
    }
    limite.limpiar();
    // Solo se reintentan fallas pasajeras. 503 = falta configurar algo (llaves, base): reintentar no lo arregla.
    // 429 = demasiadas peticiones: se espera lo que pide el servidor (máximo 1 minuto) y se reintenta hasta 2 veces
    if (res.status === 429 && k < Math.max(intentos, 2)) {
      const seg = Number(res.headers.get('Retry-After'));
      await esperarAbortable(Math.min(60, Number.isFinite(seg) && seg > 0 ? seg : 20) * 1000, init.signal ?? undefined);
      continue;
    }
    if ((res.status === 500 || res.status === 502 || res.status === 504) && k < intentos) {
      await esperarAbortable(1000 * (k + 1), init.signal ?? undefined);
      continue;
    }
    let cuerpo: Respuesta<T> | null = null;
    try {
      cuerpo = (await res.json()) as Respuesta<T>;
    } catch { /* respuesta sin JSON */ }
    if (res.status === 401) guardarSesion(null);
    if (!res.ok || !cuerpo || cuerpo.success === false) throw new ErrorApi(cuerpo?.message || `HTTP ${res.status}`, res.status);
    return cuerpo.data;
  }
};

export const iniciarSesion = async (email: string, password: string): Promise<Sesion> => {
  const s = await fetchConReintento<Sesion>('/auth', { method: 'POST', body: JSON.stringify({ email, password }) }, 0);
  guardarSesion(s);
  return s;
};

/** POST /registro: crea la cuenta en la base elegida (cabecera x-database) y deja la sesión iniciada. */
export const registrarse = async (nombre: string, email: string, password: string): Promise<Sesion> => {
  const r = await fetchConReintento<{ token: string; usuario: Sesion['usuario'] }>('/registro', { method: 'POST', body: JSON.stringify({ nombre, email, password }) }, 0);
  // /registro regresa el token sin fecha de vencimiento: se toma del propio JWT (campo exp)
  let expira_en: string;
  try {
    const exp = JSON.parse(atob(r.token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).exp as number;
    expira_en = new Date(exp * 1000).toISOString();
  } catch {
    throw new ErrorApi('La cuenta se creó, pero la respuesta del servidor no trae un token válido. Inicia sesión.', 0);
  }
  const s: Sesion = { token: r.token, usuario: r.usuario, expira_en };
  guardarSesion(s);
  return s;
};

export const cerrarSesion = () => guardarSesion(null);

// ---- Lecturas (libres, no piden token) ----

export const getSalud = (signal?: AbortSignal) =>
  fetchConReintento<{ status: string; servicios: Record<string, string> }>('/health', { signal }, 0);

/** GET /recomendaciones: modos LIBRE (sin params), ESTRATEGIA (?estrategia=) y EMPRESA (?ticker=). */
export const getRecomendaciones = (params: { estrategia?: StrategyId; ticker?: string; refrescar?: boolean }, signal?: AbortSignal, broker?: 'alpaca' | 'webull' | 'ibkr') => {
  const q = new URLSearchParams();
  if (params.estrategia) q.set('estrategia', params.estrategia);
  if (params.ticker) q.set('ticker', params.ticker);
  if (params.refrescar) q.set('refrescar', 'true');
  return fetchConReintento<RespuestaRecomendaciones>(`/recomendaciones${q.toString() ? `?${q}` : ''}`, { signal, ...(broker ? { headers: { 'x-broker': broker } } : {}) }, 2, 0);
};

/** GET /mercado/barras: velas diarias reales (Alpaca, feed IEX) → formato de la gráfica. */
/** Opciones de lectura con el broker indicado en x-broker (si no se indica, va el broker activo de la app). */
const lecturaCon = (signal?: AbortSignal, broker?: string): RequestInit => ({ signal, ...(broker ? { headers: { 'x-broker': broker } } : {}) });

export const getBarras = async (ticker: string, dias = 220, signal?: AbortSignal, broker?: string): Promise<Vela[]> => {
  const r = await fetchConReintento<{ ticker: string; barras: { t: string; o: number; h: number; l: number; c: number; v: number }[] }>(
    `/mercado/barras?ticker=${encodeURIComponent(ticker)}&dias=${dias}`, lecturaCon(signal, broker));
  return r.barras.map((b) => ({ fecha: b.t.slice(0, 10), o: b.o, h: b.h, l: b.l, c: b.c, v: b.v }));
};

/** GET /mercado/barras?timeframe=5Min|30Min…: velas intradía reales (Alpaca, feed IEX). Solo para la vista 5H / 1D / 1S. */
export const getBarrasIntradia = async (ticker: string, timeframe: '5Min' | '15Min' | '30Min' | '1Hour', limite: number, signal?: AbortSignal): Promise<VelaIntradia[]> => {
  const r = await fetchConReintento<{ barras: VelaIntradia[] }>(
    `/mercado/barras?ticker=${encodeURIComponent(ticker)}&timeframe=${timeframe}&limite=${limite}`, { signal });
  return r.barras.map((b) => ({ t: b.t, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v }));
};

/** GET /cadenas-opciones/:ticker/vencimientos: todas las fechas de vencimiento reales que Alpaca lista hasta 1 año. */
export const getVencimientos = async (ticker: string, signal?: AbortSignal): Promise<VencimientoReal[]> => {
  const r = await fetchConReintento<{ vencimientos: VencimientoReal[] }>(`/cadenas-opciones/${encodeURIComponent(ticker)}/vencimientos?dias=${DIAS_MAX_CONTRATO}`, { signal });
  return r.vencimientos ?? [];
};

/** Contrato exacto de una señal pasada (Alpaca, historia de opciones desde feb 2024). exacto=false → la bitácora deja el strike "≈". */
export interface ContratoSenal {
  fecha: string;
  tipo: 'compra' | 'venta';
  precio: number;
  exacto: boolean;
  motivo?: string;
  simbolo?: string;
  tipo_opcion?: 'call' | 'put';
  strike?: number;
  vencimiento?: string;
  /** Cierre del contrato ese día; null si no operó */
  prima?: number | null;
  fecha_prima?: string | null;
}

export const getContratosHistoricos = async (ticker: string, senales: { fecha: string; tipo: 'compra' | 'venta'; precio: number }[], signal?: AbortSignal): Promise<ContratoSenal[]> => {
  const s = senales.map((x) => `${x.fecha}|${x.tipo}|${x.precio.toFixed(2)}`).join(',');
  const r = await fetchConReintento<{ contratos: ContratoSenal[] }>(
    `/contratos-historicos?ticker=${encodeURIComponent(ticker)}&senales=${encodeURIComponent(s)}`, { signal }, 0, 90_000);
  return r.contratos;
};

interface ContratoVivo {
  occ: string;
  tipo: 'CALL' | 'PUT';
  strike: number;
  fecha_vencimiento: string;
  bid: number | null;
  ask: number | null;
  prima: number | null;
  volumen: number | null;
  alpaca: { iv: number | null; delta: number | null; gamma: number | null; theta: number | null; vega: number | null };
}

const numONull = (x: unknown): number | null => (x == null || x === '' || !Number.isFinite(Number(x)) ? null : Number(x));

/** Cadena real de opciones de un vencimiento (Alpaca): bid/ask, precio medio, IV y griegas por contrato. */
export const getCadena = async (ticker: string, vencimiento: string, signal?: AbortSignal, broker?: string): Promise<Contrato[]> => {
  const r = await fetchConReintento<{ contratos: ContratoVivo[] }>(`/cadenas-opciones/${encodeURIComponent(ticker)}/vivo?vencimiento=${vencimiento}`, lecturaCon(signal, broker));
  return (r.contratos ?? []).map((c) => ({
    occ: c.occ, tipo: c.tipo, strike: Number(c.strike), vence: c.fecha_vencimiento,
    bid: numONull(c.bid), ask: numONull(c.ask), prima: numONull(c.prima), volumen: numONull(c.volumen),
    iv: numONull(c.alpaca?.iv), delta: numONull(c.alpaca?.delta), gamma: numONull(c.alpaca?.gamma), theta: numONull(c.alpaca?.theta), vega: numONull(c.alpaca?.vega),
  }));
};

/** IV real en el dinero (la calcula el backend con la cadena de Alpaca y guarda la del día para el IV Rank). */
export const getVolatilidad = async (ticker: string, signal?: AbortSignal, broker?: string): Promise<IvReal> => {
  const r = await fetchConReintento<{ iv: number; vencimiento: string; contratos: number; spread: number | null; dias_historia: number; iv_rank: number | null; iv_percentil: number | null }>(
    `/volatilidad?ticker=${encodeURIComponent(ticker)}`, lecturaCon(signal, broker));
  return { iv: r.iv, vencimiento: r.vencimiento, contratos: r.contratos, spread: r.spread, diasHistoria: r.dias_historia, ivRank: r.iv_rank, ivPercentil: r.iv_percentil };
};

interface DividendoApi { ex_dividendo: string; pago: string | null; monto: number | null }
const dividendo = (d: DividendoApi | null) => (d ? { exDividendo: d.ex_dividendo, pago: d.pago, monto: d.monto } : null);

/** Calendario real: ex-dividendo (Alpaca), vencimientos mensuales, FOMC y resultados (si el servidor tiene la fuente). */
export const getCalendario = async (ticker: string, signal?: AbortSignal, broker?: string): Promise<CalendarioEmpresa> => {
  const r = await fetchConReintento<{ dividendos: { proximo: DividendoApi | null; ultimo: DividendoApi | null }; opex: string[]; fomc: string[]; resultados: { fecha: string; horario: string | null } | null }>(
    `/calendario?ticker=${encodeURIComponent(ticker)}`, lecturaCon(signal, broker));
  return { dividendoProximo: dividendo(r.dividendos?.proximo ?? null), dividendoUltimo: dividendo(r.dividendos?.ultimo ?? null), opex: r.opex ?? [], fomc: r.fomc ?? [], resultados: r.resultados ?? null };
};

/** Actividad de opciones: volumen contra open interest (Alpaca). */
export const getActividad = async (ticker: string, signal?: AbortSignal, broker?: string): Promise<ActividadOpciones> => {
  const r = await fetchConReintento<{
    volumen_calls: number; volumen_puts: number; open_interest_calls: number; open_interest_puts: number; put_call_volumen: number | null; total_inusuales: number;
    inusuales: { occ: string; tipo: 'CALL' | 'PUT'; strike: number; fecha_vencimiento: string; volumen: number; open_interest: number; ratio: number | null; prima_total: number | null; razones?: string[]; razones_detalle?: { texto: string; fuente: 'ESTANDAR' | 'EQUIPO'; regla: string }[] }[];
  }>(`/opciones/actividad-inusual?ticker=${encodeURIComponent(ticker)}`, lecturaCon(signal, broker));
  return {
    volumenCalls: r.volumen_calls, volumenPuts: r.volumen_puts, openInterestCalls: r.open_interest_calls, openInterestPuts: r.open_interest_puts,
    putCall: r.put_call_volumen, totalInusuales: r.total_inusuales,
    inusuales: (r.inusuales ?? []).map((c) => ({ occ: c.occ, tipo: c.tipo, strike: c.strike, vence: c.fecha_vencimiento, volumen: c.volumen, openInterest: c.open_interest, ratio: c.ratio, primaTotal: c.prima_total, razones: Array.isArray(c.razones) ? c.razones : [], razonesDetalle: Array.isArray(c.razones_detalle) ? c.razones_detalle : undefined })),
  };
};

export interface RespuestaOperaciones {
  sesion: string;
  nota: string;
  accion: { operaciones: number; odd_lots: number; pct_operaciones_odd: number | null; pct_acciones_odd: number | null; bloques: number; mayor: number };
  contratos: Record<string, { operaciones: number; contratos: number; mayor: number; bloques: number; sweeps: number; razones_detalle: { texto: string; fuente: 'ESTANDAR' | 'EQUIPO'; regla: string }[] }>;
}

/** GET /opciones/operaciones: operaciones individuales del día (odd lots de la acción; bloques y sweeps de los contratos marcados). */
export const getOperaciones = (ticker: string, contratos: string[], signal?: AbortSignal, broker?: string) =>
  fetchConReintento<RespuestaOperaciones>(`/opciones/operaciones?ticker=${encodeURIComponent(ticker)}&contratos=${contratos.slice(0, 15).map(encodeURIComponent).join(',')}`, lecturaCon(signal, broker));

/** Fundamentales de los reportes 10-K a la SEC. */
export const getFinanciero = async (ticker: string, signal?: AbortSignal, broker?: string): Promise<Financiero> => {
  const r = await fetchConReintento<{ cap_mercado: number | null; pe: number | null; deuda_ebitda: number | null; altman_z: number | null; altman_zona: Financiero['altmanZona']; piotroski: number; piotroski_evaluados: number; crec_ingresos: number | null; margen_operativo: number | null; fecha_reporte: string }>(
    `/financiero?ticker=${encodeURIComponent(ticker)}`, lecturaCon(signal, broker));
  return {
    capMercado: r.cap_mercado, pe: r.pe, deudaEbitda: r.deuda_ebitda, altmanZ: r.altman_z, altmanZona: r.altman_zona,
    piotroski: r.piotroski, piotroskiEvaluados: r.piotroski_evaluados, crecIngresos: r.crec_ingresos, margenOperativo: r.margen_operativo, fechaReporte: r.fecha_reporte,
  };
};

/** Empresas dadas de alta en la base (nombre y sector). */
export const getEmpresas = async (signal?: AbortSignal): Promise<(PerfilEmpresa & { activo: boolean })[]> => {
  const r = await fetchConReintento<{ ticker: string; nombre: string; sector?: string; activo?: boolean }[]>('/underlyings', { signal });
  return (Array.isArray(r) ? r : []).map((u) => ({ ticker: u.ticker, nombre: u.nombre, sector: u.sector ?? '', activo: u.activo !== false }));
};

/** Nombre de una empresa que no está en la lista (base o respaldo), por ejemplo las del universo de Alpaca: TM → "Toyota Motor Corporation". */
export const getNombreEmpresa = async (ticker: string, signal?: AbortSignal): Promise<string> => {
  const r = await fetchConReintento<{ nombre?: string }>(`/empresas/${encodeURIComponent(ticker)}/nombre`, { signal });
  return String(r?.nombre ?? '').trim();
};

interface NoticiaApi { titular: string; fecha: string; fuente: string | null; url: string | null; eventos: string[]; peso: number; tono: number }
const TIPOS: Noticia['tipo'][] = ['RESULTADOS', 'CALIFICACION', 'LEGAL', 'PRODUCTO', 'DIRECTIVOS', 'FUSIONES', 'MACRO'];

/** GET /noticias: noticias vía Alpaca, incluso cuando el broker operativo sea Webull. Nunca se presentan como noticias de Webull. */
export const getNoticias = async (ticker: string, signal?: AbortSignal): Promise<Omit<Noticia, 'idx'>[]> => {
  const r = await fetchConReintento<{ noticias: NoticiaApi[] }>(`/noticias?ticker=${encodeURIComponent(ticker)}&horas=168`, { signal, headers: { 'x-broker': 'alpaca' } });
  return (r.noticias ?? []).filter((n) => n.fecha).map((n) => ({
    fecha: n.fecha.slice(0, 10),
    publicada_en: n.fecha,
    titular: n.titular,
    tipo: (TIPOS.find((t) => n.eventos?.includes(t)) ?? 'MACRO') as Noticia['tipo'],
    tono: n.tono > 0 ? 'POSITIVO' : n.tono < 0 ? 'NEGATIVO' : 'NEUTRO',
    impacto: n.peso >= 3 ? 'ALTO' : n.peso >= 1 ? 'MEDIO' : 'BAJO',
    fuente: n.fuente ?? 'Alpaca',
    url: n.url && /^https?:\/\//i.test(n.url) ? n.url : undefined,
  }));
};

// ---- Mapa del mercado (pantalla de inicio, estilo Finviz) ----
export interface EmpresaMapa {
  ticker: string; nombre: string; sector: string; precio: number;
  cambio_1d: number | null; cambio_1s: number | null; cambio_1m: number | null; volumen_usd: number; fecha: string;
}
export interface SectorMapa { sector: string; empresas: number; suben: number; bajan: number; cambio_1d: number | null }
export interface RespuestaMapa {
  actualizado_en: string; broker: string; fuente?: string; total: number; suben: number; bajan: number;
  sectores: SectorMapa[]; empresas: EmpresaMapa[]; nota?: string; respaldo_alpaca?: string; simulado?: boolean; aviso_proveedor?: string;
}

/** Mapa: primero Alpaca; si falla, Webull con fuente real o simulada declarada. Sin límite de tiempo (calcula mucho). */
export const getMapa = (refrescar = false, signal?: AbortSignal): Promise<RespuestaMapa> => {
  const ruta = `/mercado/mapa${refrescar ? '?refrescar=true' : ''}`;
  return mapaConRespaldo(
    (broker) => fetchConReintento<RespuestaMapa>(ruta, { signal, headers: { 'x-broker': broker } }, 0, 0),
    () => Boolean(signal?.aborted),
  );
};

// ---- Posiciones y órdenes (lecturas libres) ----

/** Lo que regresa cada lista: { items } paginado o un arreglo (Ratio Spread). */
export const listarPosiciones = async (estrategia: StrategyId | 'coberturas', signal?: AbortSignal): Promise<Record<string, any>[]> => {
  const ruta = rutaPosicion(estrategia);
  const r = await fetchConReintento<any>(`${ruta}?limite=100`, { signal });
  return Array.isArray(r) ? r : (r?.items ?? []);
};

/** GET /:id/seguimiento: pregunta al broker cómo va la orden y actualiza la posición. */
export const seguimientoPosicion = (estrategia: StrategyId | 'coberturas', id: string) =>
  fetchConReintento<Record<string, any>>(`${rutaPosicion(estrategia)}/${encodeURIComponent(id)}/seguimiento`, {}, 0);

export interface OrdenBroker {
  id: string; cliente_orden_id?: string | null; simbolo?: string | null; lado?: string | null; tipo?: string | null;
  qty?: string | null; filled_qty?: string | null; limite?: string | null; estado?: string | null; created_at?: string | null;
}

/** GET /orders: órdenes del broker (Alpaca paper). status = open | closed | all. */
export const getOrdenes = (status: 'open' | 'closed' | 'all', signal?: AbortSignal) =>
  fetchConReintento<{ broker: string; total: number; ordenes: OrdenBroker[] }>(`/orders?status=${status}&limit=100`, { signal });

/** DELETE /orders/:id: cancela una orden que sigue abierta (pide token). */
export const cancelarOrden = (id: string) =>
  fetchConReintento<unknown>(`/orders/${encodeURIComponent(id)}`, { method: 'DELETE' }, 0);

// ---- Escrituras (piden token) ----

export const RUTA: Record<StrategyId, string> = {
  pmcc: '/estrategias/pmcc',
  wheel: '/estrategias/wheel',
  ratio_backspread: '/estrategias/ratio-spread',
  gamma_scalping: '/estrategias/gamma-scalping',
};

/** Las cuatro estrategias tienen POST /:id/ejecutar (Gamma Scalping manda el straddle; las acciones van después). */
export const puedeEjecutar = (_e: StrategyId) => true;

// ---- Gamma Scalping: rutas propias después de ejecutar ----
const rutaGamma = (id: string, paso: string) => `${RUTA.gamma_scalping}/${encodeURIComponent(id)}/${paso}`;

/** GET /:id/orden: pregunta al broker si el straddle ya se llenó (ENVIADA → ABIERTA y manda la cobertura inicial). */
export const ordenGamma = (id: string) => fetchConReintento<Record<string, any>>(rutaGamma(id, 'orden'), {}, 0);

/** POST /:id/ajustar: si la delta salió de la banda, manda al broker la compra o venta de acciones (pide token). */
export const ajustarGamma = (id: string) =>
  fetchConReintento<Record<string, any>>(rutaGamma(id, 'ajustar'), { method: 'POST', body: '{}' }, 0);

/** POST /:id/cerrar: vende el straddle y deja en cero las acciones de cobertura en el broker (pide token). */
export const cerrarGamma = (id: string) =>
  fetchConReintento<Record<string, any>>(rutaGamma(id, 'cerrar'), { method: 'POST', body: '{}' }, 0);

// ---- Gestión de una posición ABIERTA (cerrar, rolar, avanzar el ciclo del Wheel) ----
// Una orden ya mandada se maneja en el broker donde se abrió: se manda ESE broker en x-broker (si no, el backend
// responde 409 cuando el combo de arriba tiene otro broker elegido).
const conBroker = (broker?: string | null): Record<string, string> =>
  (broker ? { 'x-broker': String(broker).toLowerCase() } : {});

/** POST /estrategias/wheel/:id/cerrar: recompra la opción vendida antes de que venza (regla del 50%). */
export const cerrarWheel = (id: string, broker?: string | null, precioLimite?: number) =>
  fetchConReintento<Record<string, any>>(`${RUTA.wheel}/${encodeURIComponent(id)}/cerrar`, {
    method: 'POST', headers: conBroker(broker), body: JSON.stringify({ precio_limite: precioLimite ?? 'MID' }),
  }, 0);

/** POST /:id/rolar: recompra la opción y vende otra más lejana en una sola orden (Wheel y PMCC). */
export const rolarPosicion = (estrategia: 'wheel' | 'pmcc', id: string, broker?: string | null) =>
  fetchConReintento<Record<string, any>>(`${RUTA[estrategia]}/${encodeURIComponent(id)}/rolar`, {
    method: 'POST', headers: conBroker(broker), body: '{}',
  }, 0);

/** PUT /estrategias/wheel/:id/avanzar: registra que al vencer la opción te asignaron, expiró o te ejercieron. */
export const avanzarWheel = (id: string, accion: 'ASIGNAR' | 'EXPIRAR' | 'EJERCER') =>
  fetchConReintento<Record<string, any>>(`${RUTA.wheel}/${encodeURIComponent(id)}/avanzar`, {
    method: 'PUT', body: JSON.stringify({ accion }),
  }, 0);

/** GET /estrategias/wheel/ciclos/:ciclo_id/resumen: P&L y primas totales del ciclo completo (put → acciones → call). */
export const resumenCiclo = (cicloId: string) =>
  fetchConReintento<Record<string, any>>(`${RUTA.wheel}/ciclos/${encodeURIComponent(cicloId)}/resumen`, {}, 0);

const idDe = (doc: Record<string, unknown>): string | null => {
  const id = doc._id ?? doc.id ?? (doc.posicion as Record<string, unknown> | undefined)?._id ?? (doc.posicion as Record<string, unknown> | undefined)?.id;
  return id == null ? null : String(id);
};

/** Paso 1 de "Iniciar operación": guarda la posición (queda en BORRADOR) con el body_para_guardar de /recomendaciones. */
export const guardarPosicion = async (estrategia: StrategyId, body: unknown) => {
  const doc = await fetchConReintento<Record<string, unknown>>(RUTA[estrategia], { method: 'POST', body: JSON.stringify(body) }, 0);
  return { id: idDe(doc), doc };
};

/** Paso 2: manda la orden a Alpaca paper. Solo después de que la persona lo confirma. */
export const ejecutarPosicion = (estrategia: StrategyId, id: string) =>
  fetchConReintento<Record<string, unknown>>(`${RUTA[estrategia]}/${encodeURIComponent(id)}/ejecutar`, { method: 'POST' }, 0);

/** Ejecutar o eliminar desde la pantalla de Posiciones (incluye Coberturas, que vive en /coberturas). */
export const rutaPosicion = (e: StrategyId | 'coberturas') => (e === 'coberturas' ? '/coberturas' : RUTA[e]);
export const ejecutarDesdeLista = (e: StrategyId | 'coberturas', id: string) =>
  fetchConReintento<Record<string, unknown>>(`${rutaPosicion(e)}/${encodeURIComponent(id)}/ejecutar`, { method: 'POST' }, 0);
export const eliminarDesdeLista = (e: StrategyId | 'coberturas', id: string) =>
  fetchConReintento<unknown>(`${rutaPosicion(e)}/${encodeURIComponent(id)}`, { method: 'DELETE' }, 0);

export const eliminarPosicion = (estrategia: StrategyId, id: string) =>
  fetchConReintento<unknown>(`${RUTA[estrategia]}/${encodeURIComponent(id)}`, { method: 'DELETE' }, 0);

// ---- Forma de las respuestas de /recomendaciones (solo los campos que usa la pantalla) ----

export interface EmpresaRecomendada {
  ticker: string;
  puntaje?: number;
  precio?: number;
  spot?: number;
  motivo?: string;
  variante?: string;
  contrato?: Record<string, any>;
  monte_carlo?: { probabilidad_ganancia?: number; descripcion?: string };
  backtest?: { pl_total?: number; descripcion?: string };
  body_para_guardar?: Record<string, any>;
  [k: string]: any;
}

export interface ResultadoEstrategia {
  criterio?: string;
  empresas: EmpresaRecomendada[];
  descartadas?: { ticker: string; motivo?: string; razon?: string }[];
  error?: string;
}

export interface EfectoApi { accion: string; factor: number; motivo: string }

export interface RespuestaRecomendaciones {
  modo: 'LIBRE' | 'ESTRATEGIA' | 'EMPRESA';
  ticker?: string;
  actualizado_en: string;
  mercado_abierto: boolean;
  precio?: number;
  poder_compra?: number | null;
  broker?: 'alpaca' | 'webull' | 'ibkr';
  fuente_noticias?: 'alpaca' | null;
  fuente_datos?: Record<string, string>;
  tecnico?: {
    sesgo: string; puntaje: number; evidencia: string[];
    fuerza_tendencia?: string; degradado?: boolean;
    indicadores?: { rsi14?: { valor?: number | null }; adx14?: { adx?: number | null } };
    cierre_ultima_barra?: number | null; fecha_ultima_barra?: string | null; barras_usadas?: number;
    comparacion_precios?: { cotizacion_spot: number; cierre_ultima_barra: number; fecha_ultima_barra?: string | null; diferencia_spot_vs_cierre_pct: number; nota: string } | null;
  } | null;
  noticias?: { nivel: string; tono: string; eventos: string[]; titulares: { titular: string; fecha: string; fuente: string; url: string; tono: string }[] } | null;
  estrategias_aptas?: { estrategia: StrategyId; detalle: EmpresaRecomendada[]; noticias: EfectoApi | null; tecnico: EfectoApi | null }[];
  estrategias_no_aptas?: { estrategia: StrategyId; motivos: string[]; noticias: EfectoApi | null; tecnico: EfectoApi | null }[];
  pmcc?: ResultadoEstrategia;
  wheel?: ResultadoEstrategia;
  ratio_backspread?: ResultadoEstrategia;
  gamma_scalping?: ResultadoEstrategia;
}

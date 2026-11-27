// FIC: Datos REALES de cada empresa para toda la pantalla, en un solo almacén en memoria:
//  velas, noticias, IV (y su IV Rank), calendario, actividad de opciones, fundamentales de la SEC y las cadenas de
//  opciones de los vencimientos que usan las estrategias. Caché de 10 minutos por empresa y máximo 3 empresas cargando
//  a la vez. Si las velas no llegan, la empresa queda "sin datos" con el motivo (no hay datos de demostración).
//  Lo demás es opcional: si falla, esa parte no se muestra y se dice por qué.
// FIC: Shared real-data store (10-min cache, max 3 concurrent loads, lazy option chains).
import { useEffect, useState } from 'react';
import type { DatosReales } from '../lib/analisis';
import { DIAS_VELAS, MIN_VELAS } from '../lib/analisis';
import type { PerfilEmpresa } from '../types/screener';
import { diasEntre, vencimientos } from '../lib/dates';
import { EMPRESAS_RESPALDO } from '../lib/empresasRespaldo';
import { mezclarOperaciones } from '../lib/actividad';
import { guardarLocal, leerLocal } from '../lib/guardadoLocal';
import { leerBroker } from '../broker/broker';
import {
  getActividad, getBarras, getCadena, getCalendario, getEmpresas, getFinanciero, getNombreEmpresa, getNoticias, getOperaciones, getVolatilidad,
} from '../services/screenerApi';

export interface EstadoMercado {
  datos: DatosReales | null;
  cargando: boolean;
  /** Por qué no hay datos (null = hay datos o todavía está cargando). */
  error: string | null;
}

interface Entrada { estado: EstadoMercado; hasta: number }

const TTL_MS = 10 * 60 * 1000;
// Empresas que se descargan a la vez. Eran 3; con 6 Mercado (~20 empresas) carga en la mitad de rondas. No satura a
// Alpaca: el backend tiene su propia fila (alpacaLimitador.js) que nunca pasa su límite por minuto.
const MAX_A_LA_VEZ = 6;

const almacen = new Map<string, Entrada>();
const oyentes = new Set<() => void>();
const avisar = () => oyentes.forEach((f) => f());
const enCurso = new Set<string>();
const cola: string[] = [];
const cadenasPedidas = new Set<string>();

const CARGANDO: EstadoMercado = { datos: null, cargando: true, error: null };

// ---------- empresas (base de datos) ----------
let empresas: PerfilEmpresa[] | null = null;
let empresasError: string | null = null;
let empresasPromesa: Promise<PerfilEmpresa[]> | null = null;
const cargarEmpresas = () => {
  if (!empresasPromesa) {
    empresasPromesa = getEmpresas()
      // Si la base no tiene empresas dadas de alta (tabla underlyings vacía) se usa el universo del recomendador
      .then((lista) => {
        const activas = lista.filter((e) => e.activo);
        empresas = activas.length ? activas : EMPRESAS_RESPALDO;
        empresasError = null; avisar(); return empresas;
      })
      .catch((e: Error) => { empresas = EMPRESAS_RESPALDO; empresasError = e.message; empresasPromesa = null; avisar(); return empresas; });
  }
  return empresasPromesa;
};
const perfilDe = (ticker: string): PerfilEmpresa => empresas?.find((e) => e.ticker === ticker) ?? { ticker, nombre: ticker, sector: '' };

// Nombres que se pidieron al backend para empresas que no están en la lista (no se piden dos veces)
const nombresPedidos = new Map<string, Promise<string>>();
/** Si la empresa salió sin nombre (no está en la base ni en el respaldo), se lo pide al backend y lo agrega cuando llega. */
const completarNombre = (ticker: string) => {
  const actual = almacen.get(ticker)?.estado.datos?.perfil;
  if (!actual || actual.nombre !== ticker) return;
  if (!nombresPedidos.has(ticker)) {
    // Si falla se olvida, para volver a intentar la próxima vez que se cargue la empresa
    nombresPedidos.set(ticker, getNombreEmpresa(ticker).catch(() => { nombresPedidos.delete(ticker); return ''; }));
  }
  void nombresPedidos.get(ticker)!.then((nombre) => {
    const perfil = almacen.get(ticker)?.estado.datos?.perfil;
    if (nombre && perfil && perfil.nombre === ticker) fusionar(ticker, { perfil: { ...perfil, nombre } });
  });
};

/** Vencimientos que usan las estrategias por defecto: mensual ≥ 25 días, mensual ≥ 45 días y la LEAPS. */
export const vencimientosBase = (hoy: string): string[] => {
  const { mensuales, leaps } = vencimientos(hoy);
  const conDte = (min: number) => mensuales.find((v) => diasEntre(hoy, v) >= min) ?? mensuales[mensuales.length - 1];
  return [...new Set([conDte(25), conDte(45), leaps])];
};

const motivo = (e: unknown) => (e instanceof Error ? e.message : 'sin respuesta');

type Extras = Pick<DatosReales, 'calendario' | 'actividad' | 'financiero' | 'financieroError'>;

/**
 * Primero lo necesario para dibujar (precios, noticias, IV y cadenas) y la pantalla se muestra; calendario, actividad
 * de opciones y fundamentales (los más lentos) llegan después en `extras` y se agregan sin bloquear.
 * `broker`: si se indica, todo se pide con ESE broker (x-broker) en vez del activo; lo usa useMercadoBroker para
 * calificar en Mercado la columna del otro broker. Sin broker funciona igual que antes.
 */
export const descargar = async (ticker: string, broker?: string): Promise<{ datos: DatosReales; extras: Promise<Extras>; detalleActividad: Promise<DatosReales['actividad']> }> => {
  // La lista de empresas (base de datos) se pide al mismo tiempo que las velas: si la base está lenta o caída,
  // la gráfica no la espera (cargarEmpresas nunca falla: sin base usa la lista de respaldo)
  const [velas] = await Promise.all([getBarras(ticker, DIAS_VELAS, undefined, broker), cargarEmpresas()]);
  if (velas.length < MIN_VELAS) throw new Error(`Solo llegaron ${velas.length} velas para ${ticker} (se necesitan ${MIN_VELAS}).`);
  const hoy = velas[velas.length - 1].fecha;
  const venc = vencimientosBase(hoy);
  let financieroError: string | null = null;
  // Actividad inusual: el core de actividad solo usa los totales (volumen, put/call), así que la calificación NO espera
  // las operaciones individuales de cada contrato (bloques, sweeps, odd lots), que pueden tardar decenas de segundos.
  // Esas llegan después en `detalleActividad` y solo agregan detalle al tooltip y a la tabla.
  const actividad = getActividad(ticker, undefined, broker).catch(() => null);
  const detalleActividad: Promise<DatosReales['actividad']> = actividad.then((act) => (act
    ? getOperaciones(ticker, act.inusuales.map((c) => c.occ), undefined, broker).then((op) => mezclarOperaciones(act, op)).catch(() => null)
    : null));
  const extras: Promise<Extras> = Promise.all([
    getCalendario(ticker, undefined, broker).catch(() => null),
    actividad,
    getFinanciero(ticker, undefined, broker).catch((e) => { financieroError = motivo(e); return null; }),
  ]).then(([calendario, actividad, financiero]) => ({ calendario, actividad, financiero, financieroError }));
  let noticiasError: string | null = null;
  const [noticias, iv, ...cadenas] = await Promise.all([
    getNoticias(ticker).catch((e: unknown) => { noticiasError = motivo(e); return []; }),
    getVolatilidad(ticker, undefined, broker).catch(() => null),
    ...venc.map((v) => getCadena(ticker, v, undefined, broker).catch(() => null)),
  ]);
  const mapa: DatosReales['cadenas'] = {};
  venc.forEach((v, i) => { if (cadenas[i]) mapa[v] = cadenas[i]!; });
  if (!broker) venc.forEach((v) => cadenasPedidas.add(`${ticker}|${v}`));
  return {
    datos: { perfil: perfilDe(ticker), velas, noticias, noticiasError, iv, calendario: null, actividad: null, financiero: null, financieroError: null, cargandoExtras: true, cadenas: mapa, descargadoEn: Date.now() },
    extras,
    detalleActividad,
  };
};

// Guardado en el navegador (lib/guardadoLocal.ts): clave por broker, porque cada broker tiene sus propios precios
const claveLocal = (ticker: string) => `${leerBroker()}|${ticker.toUpperCase()}`;
/** Guarda en el navegador los datos COMPLETOS (con calendario, actividad y fundamentales) hasta que venzan. */
const guardarCompleto = (ticker: string) => {
  const e = almacen.get(ticker);
  const d = e?.estado.datos;
  if (!d || d.cargandoExtras || !(e!.hasta > Date.now()) || !Number.isFinite(e!.hasta)) return;
  void guardarLocal(claveLocal(ticker), d, e!.hasta);
};
// Empresas a las que se pidió "Reintentar": no se toman del navegador, se descargan de nuevo
const sinLocal = new Set<string>();

/** Agrega datos que llegaron después a lo que ya está en el almacén. */
const fusionar = (ticker: string, parcial: Partial<DatosReales>) => {
  const e = almacen.get(ticker);
  if (!e?.estado.datos) return;
  almacen.set(ticker, { ...e, estado: { ...e.estado, datos: { ...e.estado.datos, ...parcial } } });
  guardarCompleto(ticker);
  avisar();
};

/** Datos guardados en el navegador y todavía vigentes (null si no hay o si se pidió Reintentar). */
const desdeNavegador = async (t: string): Promise<{ datos: DatosReales; hasta: number } | null> => {
  if (sinLocal.delete(t)) return null;
  const r = await leerLocal<DatosReales>(claveLocal(t));
  return r && Array.isArray(r.valor?.velas) && r.valor.velas.length >= MIN_VELAS && !r.valor.cargandoExtras ? { datos: r.valor, hasta: r.hasta } : null;
};

const siguiente = () => {
  while (enCurso.size < MAX_A_LA_VEZ && cola.length) {
    const t = cola.shift()!;
    enCurso.add(t);
    desdeNavegador(t)
      .then((g) => {
        // Ya estaba en el navegador: se usa tal cual (mismos datos → misma calificación que cuando se descargó)
        if (g) {
          almacen.set(t, { estado: { datos: g.datos, cargando: false, error: null }, hasta: g.hasta });
          Object.keys(g.datos.cadenas).forEach((v) => cadenasPedidas.add(`${t}|${v}`));
          completarNombre(t);
          return;
        }
        return descargar(t).then(({ datos, extras, detalleActividad }) => {
          almacen.set(t, { estado: { datos, cargando: false, error: null }, hasta: Date.now() + TTL_MS });
          completarNombre(t);
          // Primero los extras (la luz ya se puede poner); después, si llega, el detalle de operaciones de la actividad
          void extras.then((x) => { fusionar(t, { ...x, cargandoExtras: false }); return detalleActividad; })
            .then((act) => { if (act) fusionar(t, { actividad: act }); });
        });
      })
      // Un error se recuerda solo 1 minuto para poder reintentar pronto
      .catch((e) => { almacen.set(t, { estado: { datos: null, cargando: false, error: motivo(e) }, hasta: Date.now() + 60_000 }); })
      .finally(() => { enCurso.delete(t); avisar(); siguiente(); });
  }
};

/**
 * Pide una empresa si no está en caché (o ya venció). `forzar` = botón Reintentar.
 * `primero` = la empresa que se está viendo en la gráfica: se adelanta en la fila para no esperar a las de la tabla.
 */
export const pedir = (ticker: string, forzar = false, primero = false) => {
  const e = almacen.get(ticker);
  if (enCurso.has(ticker)) return;
  const enCola = cola.indexOf(ticker);
  if (enCola >= 0) {
    if (primero && enCola > 0) { cola.splice(enCola, 1); cola.unshift(ticker); }
    return;
  }
  if (!forzar && e && (e.estado.cargando || e.hasta > Date.now())) return;
  if (forzar) { [...cadenasPedidas].filter((k) => k.startsWith(`${ticker}|`)).forEach((k) => cadenasPedidas.delete(k)); sinLocal.add(ticker); }
  almacen.set(ticker, { estado: CARGANDO, hasta: Infinity });
  if (primero) cola.unshift(ticker); else cola.push(ticker);
  siguiente();
};

/**
 * Pide la cadena de un vencimiento que todavía no está (por ejemplo, el que eligió el recomendador o el que se cambie en
 * el panel). Si falla se reintenta 2 veces (a los 15 y 30 s); solo entonces queda "sin cotización".
 */
export const pedirCadena = (ticker: string, vence: string, intento = 0) => {
  const clave = `${ticker}|${vence}`;
  if (intento === 0 && cadenasPedidas.has(clave)) return;
  cadenasPedidas.add(clave);
  getCadena(ticker, vence)
    .then((lista) => {
      const e = almacen.get(ticker);
      if (e?.estado.datos) fusionar(ticker, { cadenas: { ...e.estado.datos.cadenas, [vence]: lista } });
    })
    .catch(() => {
      if (intento < 2) { setTimeout(() => pedirCadena(ticker, vence, intento + 1), 15_000 * (intento + 1)); return; }
      // Sin cadena después de 3 intentos: las patas de ese vencimiento quedan "sin cotización" y no se pueden mandar
      const e = almacen.get(ticker);
      if (e?.estado.datos) fusionar(ticker, { cadenas: { ...e.estado.datos.cadenas, [vence]: [] } });
    });
};

/** Estado actual de una empresa (sin pedirla). */
export const estadoDe = (ticker: string): EstadoMercado => almacen.get(ticker)?.estado ?? CARGANDO;

/** Datos ya cargados de una empresa, o null. */
export const datosDe = (ticker: string): DatosReales | null => almacen.get(ticker)?.estado.datos ?? null;

/** Vuelve a dibujar el componente cuando el almacén cambia. */
const useAlmacen = () => {
  const [, setVersion] = useState(0);
  useEffect(() => {
    const f = () => setVersion((v) => v + 1);
    oyentes.add(f);
    return () => { oyentes.delete(f); };
  }, []);
};

/** Datos reales de UNA empresa. */
export default function useMercado(ticker: string, activo = true): EstadoMercado {
  useAlmacen();
  useEffect(() => { if (activo) pedir(ticker, false, true); }, [ticker, activo]);
  return estadoDe(ticker);
}

/** Datos reales de VARIAS empresas (modos "Por estrategia" y "Libre"): se piden de 3 en 3. */
export function useMercadoVarios(tickers: string[], activo: boolean): Record<string, EstadoMercado> {
  useAlmacen();
  const clave = tickers.join(',');
  useEffect(() => { if (activo) tickers.forEach((t) => pedir(t)); }, [clave, activo]); // eslint-disable-line react-hooks/exhaustive-deps
  return Object.fromEntries(tickers.map((t) => [t, estadoDe(t)]));
}

/** Empresas dadas de alta en la base de datos (para el buscador y los modos de varias empresas). */
export function useEmpresas(): { empresas: PerfilEmpresa[]; cargando: boolean; error: string | null } {
  useAlmacen();
  useEffect(() => { void cargarEmpresas(); }, []);
  return { empresas: empresas ?? [], cargando: empresas == null && !empresasError, error: empresasError };
}

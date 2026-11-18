// FIC: Análisis de una empresa SOLO con datos reales del backend: velas (Alpaca), noticias (Alpaca/Benzinga), IV y su
// historial (cadena de Alpaca), cadenas de opciones por vencimiento, calendario (ex-dividendo, vencimientos, FOMC),
// actividad de opciones (volumen contra open interest) y fundamentales de la SEC. No hay datos de demostración:
// si las velas no llegan, la pantalla muestra el error y un botón para reintentar.
// FIC: Company analysis from real backend data only (no demo generators).
import type {
  ActividadOpciones, Analisis, CalendarioEmpresa, Contrato, EventoCalendario, Financiero, Historia2a, IvReal, Noticia, PerfilEmpresa, Tono, Vela,
} from '../types/screener';
import { diasEntre } from './dates';
import { atr, sma, volHistorica } from './matematica';
import { macdHistograma, momentum as calcularMomentum, rsi, senalesIndicadores } from './indicadores';
import { adx, bollingerPctB, crucesMedias, puntajeTendencia } from './tendencia';
import { nivelesSR } from './soportes';
import { confluencias } from './confluencia';
import { limitar } from './quant';

/** Todo lo que el backend regresa de una empresa. Solo las velas son obligatorias; lo demás puede faltar (null). */
export interface DatosReales {
  perfil: PerfilEmpresa;
  velas: Vela[];
  noticias: Omit<Noticia, 'idx'>[];
  noticiasError?: string | null;
  iv: IvReal | null;
  calendario: CalendarioEmpresa | null;
  actividad: ActividadOpciones | null;
  financiero: Financiero | null;
  /** Motivo si el financiero no llegó (por ejemplo, falta configurar la SEC en el servidor). */
  financieroError: string | null;
  /** true mientras llegan calendario, actividad y fundamentales (se cargan después de lo principal). */
  cargandoExtras?: boolean;
  cadenas: Record<string, Contrato[]>;
}

export const MIN_VELAS = 60;
/** Días hábiles que se piden (≈ 2 años): la gráfica usa los últimos 6 meses y el core de historia usa todos. */
export const DIAS_VELAS = 500;
/** Con menos de esto no hay 2 años completos (misma regla que el backend). */
export const MIN_VELAS_2A = 400;

/**
 * Historia de 2 años con los cierres reales: rendimiento, peor caída desde un máximo, % de días arriba del promedio
 * de 200 días y volatilidad histórica. Mismas fórmulas que metricasHistoria() del recomendador del PMCC.
 */
export const historia2a = (cierres: number[]): Historia2a | null => {
  const c = cierres.filter(Number.isFinite);
  if (c.length < MIN_VELAS_2A) return null;
  let maximo = c[0];
  let caidaMax = 0;
  for (const x of c) {
    if (x > maximo) maximo = x;
    caidaMax = Math.min(caidaMax, x / maximo - 1);
  }
  let suma = c.slice(0, 200).reduce((a, b) => a + b, 0);
  let arriba = 0;
  for (let i = 200; i < c.length; i++) {
    if (c[i] > suma / 200) arriba++;
    suma += c[i] - c[i - 200];
  }
  const rend = c.slice(1).map((x, i) => Math.log(x / c[i]));
  const media = rend.reduce((a, b) => a + b, 0) / rend.length;
  const varianza = rend.reduce((a, b) => a + (b - media) ** 2, 0) / (rend.length - 1);
  return { rendimiento: c[c.length - 1] / c[0] - 1, caidaMax, diasSobreSma200: arriba / (c.length - 200), hv2a: Math.sqrt(varianza * 252), dias: c.length };
};

const tonoNum = (t: Tono) => (t === 'POSITIVO' ? 1 : t === 'NEGATIVO' ? -1 : 0);

/** Índice de la vela de esa fecha (o de la última anterior, si cayó en día inhábil); -1 si es anterior a todas. */
const idxDeFecha = (fechas: string[], fecha: string): number => {
  let k = -1;
  for (let i = 0; i < fechas.length && fechas[i] <= fecha; i++) k = i;
  return k;
};

/** Eventos de la zona futura de la gráfica con el calendario real. */
export const eventosCalendario = (c: CalendarioEmpresa | null, hoy: string): EventoCalendario[] => {
  if (!c) return [];
  const out: EventoCalendario[] = [
    ...c.opex.filter((f) => f > hoy).map((f) => ({ fecha: f, tipo: 'OPEX' as const, etiqueta: 'Vencimiento mensual de opciones' })),
    ...c.fomc.filter((f) => f > hoy).map((f) => ({ fecha: f, tipo: 'FOMC' as const, etiqueta: 'Junta de la Reserva Federal (decisión de tasas)' })),
  ];
  if (c.dividendoProximo && c.dividendoProximo.exDividendo > hoy) {
    out.push({ fecha: c.dividendoProximo.exDividendo, tipo: 'EX_DIVIDENDO', etiqueta: `Ex-dividendo${c.dividendoProximo.monto != null ? ` · $${c.dividendoProximo.monto.toFixed(3)} por acción` : ''}` });
  }
  if (c.resultados && c.resultados.fecha > hoy) {
    out.push({ fecha: c.resultados.fecha, tipo: 'RESULTADOS', etiqueta: `Resultados trimestrales${c.resultados.horario === 'bmo' ? ' (antes de abrir)' : c.resultados.horario === 'amc' ? ' (después del cierre)' : ''}` });
  }
  return out.sort((a, b) => a.fecha.localeCompare(b.fecha));
};

/**
 * Calidad financiera 0–100 con los datos de la SEC (null si no hay). Promedio ponderado de lo que sí exista:
 * Altman Z (35%), Piotroski (30%), P/E (15%) y deuda/EBITDA (20%).
 */
export const calidadFinanciera = (f: Financiero | null): number | null => {
  if (!f) return null;
  const partes: [number, number][] = [];
  if (f.altmanZ != null) partes.push([0.35, limitar(((f.altmanZ - 1.81) / (2.99 - 1.81)) * 100)]);
  if (f.piotroskiEvaluados > 0) partes.push([0.3, (f.piotroski / f.piotroskiEvaluados) * 100]);
  if (f.pe != null) partes.push([0.15, limitar(100 - Math.abs(f.pe - 20) * 1.2)]);
  if (f.deudaEbitda != null) partes.push([0.2, limitar(100 - (f.deudaEbitda - 1) * 33)]);
  const peso = partes.reduce((s, [w]) => s + w, 0);
  return peso ? partes.reduce((s, [w, v]) => s + w * v, 0) / peso : null;
};

/** Liquidez 0–100: volumen en USD de la acción, spread de las opciones en el dinero y open interest (lo que exista). */
export const calidadLiquidez = (volUsdM: number, spread: number | null, openInterest: number | null): number => {
  const partes: [number, number][] = [[0.4, limitar(((Math.log10(Math.max(volUsdM, 1e-6)) - 1) / 2.5) * 100)]];
  if (spread != null) partes.push([0.4, limitar(100 - spread * 1000)]);
  if (openInterest != null && openInterest > 0) partes.push([0.2, limitar(((Math.log10(openInterest) - 4) / 2.8) * 100)]);
  const peso = partes.reduce((s, [w]) => s + w, 0);
  return partes.reduce((s, [w, v]) => s + w * v, 0) / peso;
};

const cache = new Map<string, Analisis>();

/** Analiza una empresa con sus datos reales (se guarda en memoria mientras los datos no cambien). */
export const analizar = (d: DatosReales): Analisis => {
  const clave = [d.cargandoExtras ? 'x' : '-', d.perfil.ticker, d.perfil.nombre, d.velas[d.velas.length - 1].fecha, d.velas.length, d.noticias.length, d.iv?.iv ?? '-', d.iv?.ivRank ?? '-',
    d.calendario ? 'c' : '-', d.actividad ? 'a' : '-', d.financiero ? 'f' : '-', Object.keys(d.cadenas).sort().join('|')].join('#');
  const guardado = cache.get(clave);
  if (guardado) return guardado;

  const velas = d.velas;
  const fechas = velas.map((v) => v.fecha);
  const noticias: Noticia[] = d.noticias.map((x) => ({ ...x, idx: idxDeFecha(fechas, x.fecha) })).filter((x) => x.idx >= 0).sort((x, y) => x.idx - y.idx);
  const cierres = velas.map((v) => v.c);
  const n = velas.length;
  const spot = cierres[n - 1];
  const hoy = fechas[n - 1];
  const sma20 = sma(cierres, 20);
  const sma50 = sma(cierres, 50);
  const m20 = sma20[n - 1] ?? spot;
  const m50 = sma50[n - 1] ?? spot;
  const valorRsi = rsi(cierres);
  const hist = macdHistograma(cierres);
  const { soportes, resistencias } = nivelesSR(velas.slice(-130));
  const calendario = eventosCalendario(d.calendario, hoy);
  const res = calendario.find((e) => e.tipo === 'RESULTADOS');
  const hv20 = volHistorica(cierres, 20);
  const iv = d.iv ? d.iv.iv : hv20;
  const spreadOpciones = d.iv?.spread ?? null;
  const openInterest = d.actividad ? d.actividad.openInterestCalls + d.actividad.openInterestPuts : null;

  const S = soportes[0]?.precio ?? Math.min(...velas.slice(-60).map((v) => v.l));
  const R = resistencias[0]?.precio ?? Math.max(...velas.slice(-60).map((v) => v.h));
  const posRango = limitar((spot - S) / Math.max(R - S, 1e-9), 0, 1);

  const tendencia = puntajeTendencia(m20, m50, spot);
  const momentum = calcularMomentum(valorRsi, hist, spot);

  const peso = (x: Noticia) => (x.impacto === 'ALTO' ? 3 : x.impacto === 'MEDIO' ? 2 : 1);
  const recientes = noticias.filter((x) => x.idx >= n - 20);
  const intensidad = recientes.reduce((a, x) => a + peso(x) * Math.exp(-(n - 1 - x.idx) / 10), 0);
  const tono = recientes.reduce((a, x) => a + tonoNum(x.tono) * peso(x) * Math.exp(-(n - 1 - x.idx) / 10), 0);
  const nivelNoticias = recientes.some((x) => x.impacto === 'ALTO' && x.idx >= n - 6) || intensidad >= 4 ? 'ALTO' : intensidad >= 1.5 ? 'MEDIO' : recientes.length ? 'BAJO' : 'SIN_NOTICIAS';

  const volUsdM = velas.slice(-20).reduce((a, v) => a + v.c * v.v, 0) / 20 / 1e6;

  const crucesVentana = crucesMedias(velas, sma20, sma50).filter((c) => c.idx >= n - 130);
  const senalesInd = senalesIndicadores(velas).filter((s) => s.idx >= n - 130);

  const out: Analisis = {
    perfil: d.perfil, velas, sma20, sma50, spot,
    cambioPct: spot / cierres[n - 2] - 1,
    rsi: valorRsi, macdHist: hist, adx: adx(velas), bbPctB: bollingerPctB(cierres), atr: atr(velas),
    hv20, iv, ivFuente: d.iv ? 'ALPACA' : 'HV20', ivVencimiento: d.iv?.vencimiento ?? null,
    ivRank: d.iv?.ivRank ?? null, ivDiasHistoria: d.iv?.diasHistoria ?? 0,
    primaVol: hv20 > 0 ? iv / hv20 : 1, spreadOpciones,
    soportes, resistencias, posRango, tendencia, momentum,
    cruces: crucesVentana,
    senalesInd,
    confluencias: confluencias(crucesVentana, senalesInd),
    historia: historia2a(cierres),
    noticias, tonoNoticias: Math.tanh(tono / 3), nivelNoticias,
    calendario,
    diasAResultados: res ? diasEntre(hoy, res.fecha) : null,
    volUsdM, openInterest, actividad: d.actividad,
    calidadLiquidez: calidadLiquidez(volUsdM, spreadOpciones, openInterest),
    financiero: d.financiero,
    calidadFinanciera: calidadFinanciera(d.financiero),
    cadenas: d.cadenas,
  };
  cache.set(clave, out);
  return out;
};

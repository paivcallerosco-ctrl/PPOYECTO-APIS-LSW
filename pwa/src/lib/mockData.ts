// FIC: Datos de DEMOSTRACIÓN sembrados por ticker (velas, noticias, institucionales, calendario y fundamentales).
// Sustituyen a los endpoints que el backend todavía no expone (barras, institucional, financiero). Ver QUE-DEBE-LLEVAR.md.
// FIC: Seeded DEMO data per ticker; stands in for backend endpoints not built yet.
import type {
  Analisis, EventoCalendario, EventoInstitucional, Noticia, PerfilEmpresa, Tono, Vela,
} from '../types/screener';
import { diasEntre, fechaLarga, habilesHasta, hoyUtc, iso, sumarDias, tercerViernes, deIso } from './dates';
import {
  adx, atr, bollingerPctB, crucesMedias, macdHistograma, nivelesSR, rsi, sma, volHistorica,
} from './indicators';
import { elegir, entre, generador, normal, semillaDe } from './random';
import { limitar } from './quant';

export const PERFILES: PerfilEmpresa[] = [
  { ticker: 'TSLA', nombre: 'Tesla, Inc.', sector: 'Consumo cíclico · Autos', bolsa: 'NASDAQ', precioBase: 418.6, vol: 0.55, deriva: 0.25, ivPremium: 1.08, ivRank: 46, spreadOpciones: 0.012, oi: 4_800_000, dividendo: false,
    fundamentales: { pe: 168, deudaEbitda: 0.4, altmanZ: 9.8, piotroski: 5, crecimientoIngresos: 0.02, margenOperativo: 0.06, capMercadoB: 1350 } },
  { ticker: 'NVDA', nombre: 'NVIDIA Corporation', sector: 'Tecnología · Semiconductores', bolsa: 'NASDAQ', precioBase: 191.4, vol: 0.45, deriva: 0.35, ivPremium: 1.05, ivRank: 38, spreadOpciones: 0.01, oi: 6_200_000, dividendo: true,
    fundamentales: { pe: 52, deudaEbitda: 0.2, altmanZ: 14.2, piotroski: 8, crecimientoIngresos: 0.62, margenOperativo: 0.61, capMercadoB: 4650 } },
  { ticker: 'AAPL', nombre: 'Apple Inc.', sector: 'Tecnología · Hardware', bolsa: 'NASDAQ', precioBase: 268.2, vol: 0.26, deriva: 0.12, ivPremium: 1.0, ivRank: 22, spreadOpciones: 0.015, oi: 3_900_000, dividendo: true,
    fundamentales: { pe: 35, deudaEbitda: 0.7, altmanZ: 8.1, piotroski: 7, crecimientoIngresos: 0.06, margenOperativo: 0.31, capMercadoB: 3970 } },
  { ticker: 'MSFT', nombre: 'Microsoft Corporation', sector: 'Tecnología · Software', bolsa: 'NASDAQ', precioBase: 512.3, vol: 0.24, deriva: 0.14, ivPremium: 1.04, ivRank: 31, spreadOpciones: 0.016, oi: 1_900_000, dividendo: true,
    fundamentales: { pe: 37, deudaEbitda: 0.3, altmanZ: 10.4, piotroski: 8, crecimientoIngresos: 0.16, margenOperativo: 0.45, capMercadoB: 3810 } },
  { ticker: 'WMT', nombre: 'Walmart Inc.', sector: 'Consumo defensivo · Minoristas', bolsa: 'NASDAQ', precioBase: 104.9, vol: 0.2, deriva: 0.18, ivPremium: 1.06, ivRank: 41, spreadOpciones: 0.022, oi: 1_100_000, dividendo: true,
    fundamentales: { pe: 39, deudaEbitda: 1.2, altmanZ: 5.6, piotroski: 7, crecimientoIngresos: 0.05, margenOperativo: 0.042, capMercadoB: 840 } },
  { ticker: 'META', nombre: 'Meta Platforms, Inc.', sector: 'Comunicación · Internet', bolsa: 'NASDAQ', precioBase: 627.5, vol: 0.38, deriva: 0.05, ivPremium: 1.12, ivRank: 63, spreadOpciones: 0.018, oi: 1_500_000, dividendo: true,
    fundamentales: { pe: 27, deudaEbitda: 0.5, altmanZ: 7.9, piotroski: 6, crecimientoIngresos: 0.22, margenOperativo: 0.41, capMercadoB: 1580 } },
  { ticker: 'AMZN', nombre: 'Amazon.com, Inc.', sector: 'Consumo cíclico · Internet', bolsa: 'NASDAQ', precioBase: 238.7, vol: 0.32, deriva: 0.1, ivPremium: 1.03, ivRank: 35, spreadOpciones: 0.013, oi: 3_100_000, dividendo: false,
    fundamentales: { pe: 34, deudaEbitda: 0.9, altmanZ: 6.3, piotroski: 7, crecimientoIngresos: 0.11, margenOperativo: 0.11, capMercadoB: 2540 } },
  { ticker: 'GOOGL', nombre: 'Alphabet Inc.', sector: 'Comunicación · Internet', bolsa: 'NASDAQ', precioBase: 284.1, vol: 0.3, deriva: 0.3, ivPremium: 1.02, ivRank: 29, spreadOpciones: 0.014, oi: 2_400_000, dividendo: true,
    fundamentales: { pe: 28, deudaEbitda: 0.2, altmanZ: 11.7, piotroski: 8, crecimientoIngresos: 0.14, margenOperativo: 0.33, capMercadoB: 3440 } },
  { ticker: 'AMD', nombre: 'Advanced Micro Devices', sector: 'Tecnología · Semiconductores', bolsa: 'NASDAQ', precioBase: 236.8, vol: 0.52, deriva: 0.3, ivPremium: 1.1, ivRank: 58, spreadOpciones: 0.017, oi: 2_700_000, dividendo: false,
    fundamentales: { pe: 118, deudaEbitda: 0.6, altmanZ: 6.9, piotroski: 6, crecimientoIngresos: 0.32, margenOperativo: 0.1, capMercadoB: 385 } },
  { ticker: 'JPM', nombre: 'JPMorgan Chase & Co.', sector: 'Financiero · Bancos', bolsa: 'NYSE', precioBase: 308.4, vol: 0.22, deriva: 0.08, ivPremium: 1.0, ivRank: 26, spreadOpciones: 0.024, oi: 900_000, dividendo: true,
    fundamentales: { pe: 15, deudaEbitda: 3.1, altmanZ: 1.6, piotroski: 6, crecimientoIngresos: 0.04, margenOperativo: 0.38, capMercadoB: 850 } },
];

const FONDOS = ['Vanguard Group', 'BlackRock', 'State Street', 'Fidelity', 'ARK Invest', 'Citadel Advisors', 'Renaissance Tech.', 'Bridgewater', 'Norges Bank', 'Capital Research'];

const PLANTILLAS: Record<Noticia['tipo'], Record<Tono, string[]>> = {
  RESULTADOS: {
    POSITIVO: ['Resultados trimestrales superan estimados; eleva guía anual', 'Ingresos récord en el trimestre, margen por arriba de lo esperado'],
    NEGATIVO: ['Resultados por debajo del consenso; recorta guía', 'Margen operativo se contrae y decepciona al mercado'],
    NEUTRO: ['Resultados en línea con lo esperado; mantiene guía'],
  },
  CALIFICACION: {
    POSITIVO: ['Morgan Stanley sube recomendación a Compra', 'Goldman eleva precio objetivo en 15%'],
    NEGATIVO: ['Analistas bajan recomendación a Neutral', 'Recorte de precio objetivo por valuación exigente'],
    NEUTRO: ['Inicio de cobertura con recomendación Mantener'],
  },
  LEGAL: {
    POSITIVO: ['Tribunal desestima demanda colectiva'],
    NEGATIVO: ['Regulador abre investigación por prácticas comerciales', 'Demanda colectiva por declaraciones a inversionistas'],
    NEUTRO: ['Acuerdo extrajudicial sin impacto material'],
  },
  PRODUCTO: {
    POSITIVO: ['Anuncia nueva línea de productos con alta demanda', 'Firma contrato plurianual con cliente clave'],
    NEGATIVO: ['Retraso en el lanzamiento de su producto principal', 'Llamado a revisión de unidades por falla'],
    NEUTRO: ['Presenta actualización de su plataforma'],
  },
  DIRECTIVOS: {
    POSITIVO: ['Nombra nuevo director de operaciones con amplia trayectoria'],
    NEGATIVO: ['Renuncia inesperada del director financiero'],
    NEUTRO: ['Cambios en el consejo de administración'],
  },
  FUSIONES: {
    POSITIVO: ['Adquiere startup de IA para reforzar su oferta'],
    NEGATIVO: ['Cancela adquisición tras revisión antimonopolio'],
    NEUTRO: ['Explora venta de una división no estratégica'],
  },
  MACRO: {
    POSITIVO: ['Inflación baja más de lo esperado; sube el sector'],
    NEGATIVO: ['Aranceles nuevos presionan al sector'],
    NEUTRO: ['Mercado a la espera de la decisión de la Fed'],
  },
};

// FIC: Fechas FOMC publicadas por la Fed; las de 2027 son estimadas y se marcan así en la gráfica.
// FIC: Published FOMC dates; 2027 ones are estimates and labelled as such.
const FOMC = [
  { fecha: '2026-12-09', etiqueta: 'FOMC' },
  { fecha: '2027-01-27', etiqueta: 'FOMC (estimada)' },
  { fecha: '2027-03-17', etiqueta: 'FOMC (estimada)' },
];

const BARRAS = 190; // suficientes para SMA50 desde el inicio de una vista de 6 meses
const tonoNum = (t: Tono) => (t === 'POSITIVO' ? 1 : t === 'NEGATIVO' ? -1 : 0);

const generarNoticias = (perfil: PerfilEmpresa, fechas: string[], rand: () => number): Noticia[] => {
  const n = fechas.length;
  const ultimaRes = n - 1 - Math.floor(entre(rand, 12, 40));
  const indices: { idx: number; tipo: Noticia['tipo']; impacto: Noticia['impacto'] }[] = [
    { idx: ultimaRes, tipo: 'RESULTADOS', impacto: 'ALTO' },
    { idx: ultimaRes - 63, tipo: 'RESULTADOS', impacto: 'ALTO' },
  ];
  const otros: Noticia['tipo'][] = ['CALIFICACION', 'LEGAL', 'PRODUCTO', 'DIRECTIVOS', 'FUSIONES', 'MACRO', 'CALIFICACION'];
  for (let k = 0; k < 5; k++) {
    let idx = Math.floor(entre(rand, 60, n - 2));
    while (indices.some((x) => Math.abs(x.idx - idx) < 4)) idx = Math.floor(entre(rand, 60, n - 2));
    indices.push({ idx, tipo: elegir(rand, otros), impacto: rand() < 0.2 ? 'ALTO' : rand() < 0.6 ? 'MEDIO' : 'BAJO' });
  }
  return indices
    .filter((x) => x.idx >= 55 && x.idx < n)
    .map(({ idx, tipo, impacto }) => {
      const r = rand();
      const tono: Tono = r < 0.45 ? 'POSITIVO' : r < 0.8 ? 'NEGATIVO' : 'NEUTRO';
      return { idx, fecha: fechas[idx], titular: `${perfil.ticker}: ${elegir(rand, PLANTILLAS[tipo][tono])}`, tipo, tono, impacto, fuente: 'Benzinga vía Alpaca' };
    })
    .sort((a, b) => a.idx - b.idx);
};

const generarVelas = (perfil: PerfilEmpresa, fechas: string[], noticias: Noticia[], rand: () => number): Vela[] => {
  const sd = perfil.vol / Math.sqrt(252);
  const mu = perfil.deriva / 252;
  const saltos = new Map(noticias.map((x) => [x.idx, tonoNum(x.tono) * (x.impacto === 'ALTO' ? entre(rand, 0.035, 0.08) : x.impacto === 'MEDIO' ? entre(rand, 0.012, 0.03) : 0.006)]));
  // FIC: régimen de rango (reversión a la media) en un tramo intermedio, para que existan soportes/resistencias claros.
  // FIC: a mid-period mean-reverting regime so clear S/R levels exist.
  const iniRango = Math.floor(entre(rand, 70, 110));
  const finRango = iniRango + Math.floor(entre(rand, 30, 45));
  let precio = 100;
  let ancla = 100;
  const crudo: Vela[] = [];
  fechas.forEach((fecha, i) => {
    const enRango = i >= iniRango && i <= finRango;
    if (i === iniRango) ancla = precio;
    const reversion = enRango ? -0.12 * Math.log(precio / ancla) : 0;
    const r = (enRango ? 0 : mu) + reversion + sd * normal(rand) * (enRango ? 0.8 : 1) + (saltos.get(i) ?? 0);
    const o = precio * (1 + sd * 0.25 * normal(rand));
    const c = precio * Math.exp(r);
    const h = Math.max(o, c) * (1 + Math.abs(normal(rand)) * sd * 0.45);
    const l = Math.min(o, c) * (1 - Math.abs(normal(rand)) * sd * 0.45);
    const base = (perfil.fundamentales.capMercadoB * 1e9 * 0.006) / perfil.precioBase;
    const v = base * (1 + (2.5 * Math.abs(r)) / sd) * entre(rand, 0.7, 1.3) * (saltos.has(i) ? 2.2 : 1);
    crudo.push({ fecha, o, h, l, c, v });
    precio = c;
  });
  const escala = (perfil.precioBase * (1 + entre(rand, -0.02, 0.02))) / precio;
  return crudo.map((x) => ({ fecha: x.fecha, o: x.o * escala, h: x.h * escala, l: x.l * escala, c: x.c * escala, v: Math.round(x.v) }));
};

const generarInstitucional = (fechas: string[], velas: Vela[], rand: () => number): EventoInstitucional[] => {
  const n = fechas.length;
  const out: EventoInstitucional[] = [];
  // 13F: se presentan ~45 días después del cierre de trimestre (15 feb, 15 may, 14 ago, 14 nov)
  const hoy = deIso(fechas[n - 1]);
  for (let k = 0; k < 8; k++) {
    const anio = hoy.getUTCFullYear() - (k >= 4 ? 1 : 0);
    const mes = [1, 4, 7, 10][k % 4];
    const f = iso(new Date(Date.UTC(anio, mes, 14)));
    const idx = fechas.findIndex((x) => x >= f);
    if (idx >= 60 && idx < n && !out.some((e) => e.idx === idx)) {
      const lado = rand() < 0.65 ? 'COMPRA' : 'VENTA';
      const fondo = elegir(rand, FONDOS.slice(0, 5));
      const montoM = Math.round(entre(rand, 280, 2600));
      out.push({ idx, fecha: fechas[idx], fondo, lado, montoM, fuente: '13F', detalle: `${fondo} ${lado === 'COMPRA' ? 'aumentó' : 'redujo'} su posición (reporte 13F del trimestre).` });
    }
  }
  for (let k = 0; k < 4; k++) {
    let idx = Math.floor(entre(rand, 70, n - 1));
    while (out.some((e) => Math.abs(e.idx - idx) < 6)) idx = Math.floor(entre(rand, 70, n - 1));
    const sube = velas[Math.min(idx + 5, n - 1)].c > velas[idx].c;
    const lado = rand() < 0.7 ? (sube ? 'COMPRA' : 'VENTA') : sube ? 'VENTA' : 'COMPRA';
    const montoM = Number(entre(rand, 2.5, 38).toFixed(1));
    out.push({ idx, fecha: fechas[idx], fondo: elegir(rand, FONDOS.slice(5)), lado, montoM, fuente: 'Flujo de opciones',
      detalle: `Sweep de ${lado === 'COMPRA' ? 'calls' : 'puts'} fuera del dinero, volumen 6× el open interest, prima pagada en el ask.` });
  }
  return out.sort((a, b) => a.idx - b.idx);
};

const generarCalendario = (perfil: PerfilEmpresa, hoy: string, ultimaRes: string, rand: () => number): EventoCalendario[] => {
  const out: EventoCalendario[] = [];
  let prox = iso(sumarDias(deIso(ultimaRes), 91));
  while (prox <= hoy) prox = iso(sumarDias(deIso(prox), 91));
  out.push({ fecha: prox, tipo: 'RESULTADOS', etiqueta: 'Resultados (estimado)' });
  FOMC.filter((f) => f.fecha > hoy && diasEntre(hoy, f.fecha) < 120).forEach((f) => out.push({ fecha: f.fecha, tipo: 'FOMC', etiqueta: f.etiqueta }));
  const d = deIso(hoy);
  for (let k = 0; k < 4; k++) {
    const f = tercerViernes(d.getUTCFullYear() + Math.floor((d.getUTCMonth() + k) / 12), (d.getUTCMonth() + k) % 12);
    if (f > hoy && out.filter((e) => e.tipo === 'OPEX').length < 3) out.push({ fecha: f, tipo: 'OPEX', etiqueta: 'Vencimiento mensual' });
  }
  if (perfil.dividendo) out.push({ fecha: iso(sumarDias(d, Math.floor(entre(rand, 12, 50)))), tipo: 'EX_DIVIDENDO', etiqueta: 'Ex-dividendo' });
  return out.sort((a, b) => a.fecha.localeCompare(b.fecha));
};

const cache = new Map<string, Analisis>();

/** Datos REALES del backend que reemplazan a los de demostración (velas de /mercado/barras y noticias de /noticias). */
export interface DatosReales {
  velas: Vela[];
  noticias?: Omit<Noticia, 'idx'>[];
}

/** Perfil de una empresa: el de la lista demo o uno genérico (con fundamentales de demostración) para cualquier ticker. */
export const perfilDe = (ticker: string): PerfilEmpresa => {
  const t = ticker.toUpperCase();
  const conocido = PERFILES.find((p) => p.ticker === t);
  if (conocido) return conocido;
  return {
    ...PERFILES[0], ticker: t, nombre: t, sector: 'Sector no disponible', bolsa: 'EE. UU.', dividendo: false,
    ivRank: 40, fundamentales: { pe: 25, deudaEbitda: 1, altmanZ: 3, piotroski: 5, crecimientoIngresos: 0.05, margenOperativo: 0.15, capMercadoB: 100 },
  };
};

/** Índice de la vela de esa fecha (o de la última anterior, si cayó en día inhábil); -1 si es anterior a todas. */
const idxDeFecha = (fechas: string[], fecha: string): number => {
  let k = -1;
  for (let i = 0; i < fechas.length && fechas[i] <= fecha; i++) k = i;
  return k;
};

/**
 * Analiza una empresa y calcula todos los indicadores una sola vez (se guarda en memoria).
 * Sin `reales` todo es de demostración. Con `reales` las velas (y las noticias, si vienen) son las del backend;
 * institucional, calendario y fundamentales siguen siendo de demostración hasta que existan sus endpoints.
 */
export const analizar = (ticker: string, reales?: DatosReales | null): Analisis => {
  const usarReales = !!reales && reales.velas.length >= 60;
  const clave = usarReales ? `${ticker}|${reales!.velas[reales!.velas.length - 1].fecha}|${reales!.velas.length}|${reales!.noticias?.length ?? -1}` : ticker;
  const guardado = cache.get(clave);
  if (guardado) return guardado;
  const perfil = perfilDe(ticker);
  const rand = generador(semillaDe(perfil.ticker));
  const fechas = usarReales ? reales!.velas.map((v) => v.fecha) : habilesHasta(hoyUtc(), BARRAS);
  const noticias: Noticia[] = usarReales && reales!.noticias
    ? reales!.noticias.map((x) => ({ ...x, idx: idxDeFecha(fechas, x.fecha) })).filter((x) => x.idx >= 0).sort((x, y) => x.idx - y.idx)
    : generarNoticias(perfil, fechas, rand);
  const velas = usarReales ? reales!.velas : generarVelas(perfil, fechas, noticias, rand);
  const cierres = velas.map((v) => v.c);
  const n = velas.length;
  const spot = cierres[n - 1];
  const sma20 = sma(cierres, 20);
  const sma50 = sma(cierres, 50);
  const m20 = sma20[n - 1] ?? spot;
  const m50 = sma50[n - 1] ?? spot;
  const valorRsi = rsi(cierres);
  const hist = macdHistograma(cierres);
  const valorAdx = adx(velas);
  const { soportes, resistencias } = nivelesSR(velas.slice(-130));
  const institucional = generarInstitucional(fechas, velas, rand);
  const ultimaRes = noticias.filter((x) => x.tipo === 'RESULTADOS').map((x) => x.fecha).pop() ?? fechas[Math.max(n - 30, 0)];
  const calendario = generarCalendario(perfil, fechas[n - 1], ultimaRes, rand);
  const hv20 = volHistorica(cierres, 20);
  const iv = (0.5 * hv20 + 0.5 * perfil.vol) * perfil.ivPremium;

  const S = soportes[0]?.precio ?? Math.min(...velas.slice(-60).map((v) => v.l));
  const R = resistencias[0]?.precio ?? Math.max(...velas.slice(-60).map((v) => v.h));
  const posRango = limitar((spot - S) / Math.max(R - S, 1e-9), 0, 1);

  const base = Math.tanh((m20 / m50 - 1) * 12);
  const tendencia = limitar(base * 0.75 + (spot > m20 ? 0.25 : -0.25), -1, 1);
  const momentum = limitar(((valorRsi - 50) / 25) * 0.5 + Math.tanh(hist / (spot * 0.004)) * 0.5, -1, 1);

  const desde = n - 90;
  const neto13F = institucional.filter((e) => e.idx >= desde && e.fuente === '13F').reduce((a, e) => a + (e.lado === 'COMPRA' ? e.montoM : -e.montoM), 0);
  const netoFlujo = institucional.filter((e) => e.idx >= desde && e.fuente !== '13F').reduce((a, e) => a + (e.lado === 'COMPRA' ? e.montoM : -e.montoM), 0);

  const peso = (x: Noticia) => (x.impacto === 'ALTO' ? 3 : x.impacto === 'MEDIO' ? 2 : 1);
  const recientes = noticias.filter((x) => x.idx >= n - 20);
  const intensidad = recientes.reduce((a, x) => a + peso(x) * Math.exp(-(n - 1 - x.idx) / 10), 0);
  const tono = recientes.reduce((a, x) => a + tonoNum(x.tono) * peso(x) * Math.exp(-(n - 1 - x.idx) / 10), 0);
  const nivelNoticias = recientes.some((x) => x.impacto === 'ALTO' && x.idx >= n - 6) || intensidad >= 4 ? 'ALTO' : intensidad >= 1.5 ? 'MEDIO' : recientes.length ? 'BAJO' : 'SIN_NOTICIAS';

  const volUsdM = velas.slice(-20).reduce((a, v) => a + v.c * v.v, 0) / 20 / 1e6;
  const f = perfil.fundamentales;
  const z = limitar(((f.altmanZ - 1.81) / (2.99 - 1.81)) * 100);
  const calidadFinanciera = 0.35 * z + 0.3 * (f.piotroski / 9) * 100 + 0.15 * limitar(100 - Math.abs(f.pe - 20) * 1.2) + 0.2 * limitar(100 - (f.deudaEbitda - 1) * 33);
  const calidadLiquidez = 0.4 * limitar(((Math.log10(volUsdM) - 1) / 2.5) * 100) + 0.4 * limitar(100 - perfil.spreadOpciones * 1000) + 0.2 * limitar(((Math.log10(perfil.oi) - 4) / 2.8) * 100);

  const res: Analisis = {
    perfil, velas, sma20, sma50, spot,
    cambioPct: spot / cierres[n - 2] - 1,
    rsi: valorRsi, macdHist: hist, adx: valorAdx, bbPctB: bollingerPctB(cierres), atr: atr(velas),
    hv20, iv, ivRank: perfil.ivRank,
    soportes, resistencias, posRango, tendencia, momentum,
    cruces: crucesMedias(velas, sma20, sma50).filter((c) => c.idx >= n - 130),
    institucional, flujoNetoM: neto13F + netoFlujo,
    noticias, tonoNoticias: Math.tanh(tono / 3), nivelNoticias,
    calendario,
    diasAResultados: diasEntre(fechas[n - 1], calendario.find((e) => e.tipo === 'RESULTADOS')!.fecha),
    volUsdM, calidadFinanciera, calidadLiquidez,
    fuente: usarReales ? 'REAL' : 'DEMO',
  };
  cache.set(clave, res);
  return res;
};

/** Señal institucional −1..1: mitad 13F (escala 800 M) y mitad flujo de opciones (escala 15 M). */
export const senalInstitucional = (a: Analisis): number => {
  const n = a.velas.length;
  const rec = a.institucional.filter((e) => e.idx >= n - 90);
  const neto = (fuente: string) => rec.filter((e) => (fuente === '13F' ? e.fuente === '13F' : e.fuente !== '13F')).reduce((s, e) => s + (e.lado === 'COMPRA' ? e.montoM : -e.montoM), 0);
  return 0.5 * Math.tanh(neto('13F') / 800) + 0.5 * Math.tanh(neto('flujo') / 15);
};

export const hoyMercado = (): string => fechaLarga(habilesHasta(hoyUtc(), 1)[0]);

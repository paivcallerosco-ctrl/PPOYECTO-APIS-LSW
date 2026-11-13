// FIC: Contratos de datos de la pantalla del screener. Los nombres siguen el español del backend
// (puntaje, sesgo, evidencia, tono, titulares) para que el mapeo con la API sea directo.
// FIC: Screener page data contracts; names mirror the backend's Spanish fields.

export type StrategyId = 'pmcc' | 'wheel' | 'ratio_backspread' | 'gamma_scalping';
export type Modo = 'LIBRE' | 'ESTRATEGIA' | 'EMPRESA';

export interface Vela {
  fecha: string; // ISO yyyy-mm-dd
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

export interface Nivel {
  precio: number;
  toques: number;
  tipo: 'SOPORTE' | 'RESISTENCIA';
  fuerza: number; // 0..1
}

export interface Cruce {
  idx: number;
  tipo: 'COMPRA' | 'VENTA';
  precio: number;
  motivo: string;
}

export interface EventoInstitucional {
  idx: number;
  fecha: string;
  fondo: string;
  lado: 'COMPRA' | 'VENTA';
  montoM: number; // millones de USD
  fuente: '13F' | 'Flujo de opciones';
  detalle: string;
}

export type Tono = 'POSITIVO' | 'NEGATIVO' | 'NEUTRO';

export interface Noticia {
  idx: number;
  fecha: string;
  titular: string;
  tipo: 'RESULTADOS' | 'CALIFICACION' | 'LEGAL' | 'PRODUCTO' | 'DIRECTIVOS' | 'FUSIONES' | 'MACRO';
  tono: Tono;
  impacto: 'ALTO' | 'MEDIO' | 'BAJO';
  fuente: string;
}

export interface EventoCalendario {
  fecha: string;
  tipo: 'RESULTADOS' | 'FOMC' | 'OPEX' | 'EX_DIVIDENDO';
  etiqueta: string;
}

export interface Fundamentales {
  pe: number;
  deudaEbitda: number;
  altmanZ: number;
  piotroski: number;
  crecimientoIngresos: number; // decimal
  margenOperativo: number; // decimal
  capMercadoB: number; // miles de millones
}

export interface PerfilEmpresa {
  ticker: string;
  nombre: string;
  sector: string;
  bolsa: string;
  precioBase: number;
  vol: number; // volatilidad anual
  deriva: number;
  ivPremium: number; // IV / HV
  ivRank: number; // 0..100
  spreadOpciones: number; // decimal
  oi: number;
  dividendo: boolean;
  fundamentales: Fundamentales;
}

/** Todo lo que se calcula de una empresa a partir de sus velas y eventos (una sola vez por ticker). */
export interface Analisis {
  perfil: PerfilEmpresa;
  velas: Vela[];
  sma20: (number | null)[];
  sma50: (number | null)[];
  spot: number;
  cambioPct: number;
  rsi: number;
  macdHist: number;
  adx: number;
  bbPctB: number;
  atr: number;
  hv20: number;
  iv: number;
  ivRank: number;
  soportes: Nivel[];
  resistencias: Nivel[];
  posRango: number; // 0 = en soporte, 1 = en resistencia
  tendencia: number; // -1..1
  momentum: number; // -1..1
  cruces: Cruce[];
  institucional: EventoInstitucional[];
  flujoNetoM: number;
  noticias: Noticia[];
  tonoNoticias: number; // -1..1
  nivelNoticias: 'ALTO' | 'MEDIO' | 'BAJO' | 'SIN_NOTICIAS';
  calendario: EventoCalendario[];
  diasAResultados: number;
  volUsdM: number;
  calidadFinanciera: number; // 0..100
  calidadLiquidez: number; // 0..100
  /** REAL = velas (y noticias) del backend; DEMO = todo generado. Institucional, calendario y fundamentales siempre son demo. */
  fuente?: 'REAL' | 'DEMO';
}

export interface Pierna {
  accion: 'COMPRA' | 'VENTA';
  tipo: 'CALL' | 'PUT' | 'ACCION';
  strike: number; // en ACCION: precio de entrada
  cantidad: number; // por unidad de estrategia (acciones en ACCION)
  prima: number; // por acción
  vence: string; // ISO
  dte: number;
  delta: number;
  gamma: number;
  theta: number;
  vega: number;
}

export interface Griegas {
  delta: number; // acciones equivalentes
  gamma: number;
  theta: number; // USD por día
  vega: number; // USD por 1 punto de IV
}

export interface PlanInput {
  deltaObjetivo: number;
  strikePrincipal?: number;
  strikeSecundario?: number;
  vence: string; // ISO de la pata principal
  fechaInicio: string;
  contratos: number;
}

export interface Plan {
  estrategia: StrategyId;
  variante: string;
  ticker: string;
  hoy: string;
  spot: number;
  iv: number;
  input: PlanInput;
  piernas: Pierna[];
  fechaInicio: string;
  fechaFin: string;
  dteFin: number;
  strikePrincipal: number;
  strikeSecundario: number | null;
  deltaPrincipal: number;
  netoPorContrato: number; // + crédito, − débito (USD)
  maxGanancia: number | 'ILIMITADA';
  maxPerdida: number | 'ILIMITADA';
  breakevens: number[];
  zonasGanancia: [number, number][];
  griegas: Griegas;
  accionesCobertura: number;
  plEn: (precio: number) => number;
}

export interface ResultadoMC {
  trayectorias: number;
  ganadoras: number;
  probabilidad: number;
  plPromedio: number;
}

export interface ResultadoBacktest {
  operaciones: number;
  ganadoras: number;
  acierto: number;
  diasHabiles: number;
}

export interface CoreDef {
  id: string;
  nombre: string;
  grupo: 'GRAFICA' | 'EMPRESA' | 'OPCION';
  descripcion: string;
  pesoBase: number;
  fuente: string; // endpoint del backend o "pendiente"
  estadoApi: 'API' | 'PARCIAL' | 'PENDIENTE';
  color?: string; // si se dibuja en la gráfica
}

export interface CoreConfig {
  activo: boolean;
  peso: number;
}

export interface CoreLectura {
  id: string;
  lectura: string; // valor corto que se ve en el panel
}

export interface CorePuntaje {
  id: string;
  sub: number; // 0..100
  razon: string;
  formula?: string;
}

export interface Evaluacion {
  ticker: string;
  estrategia: StrategyId;
  plan: Plan;
  mc: ResultadoMC;
  backtest: ResultadoBacktest;
  puntajes: CorePuntaje[];
  compatibilidad: number; // 0..100
  sumaPesos: number;
  sumaPonderada: number;
  vetos: string[];
  estado: 'OPERABLE' | 'VIGILAR' | 'NO_RECOMENDADA' | 'BLOQUEADA';
}

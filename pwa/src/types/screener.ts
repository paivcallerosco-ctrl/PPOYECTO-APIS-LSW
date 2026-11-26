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

/** Señal fechada del core de indicadores: el RSI entra a sobrecompra/sobreventa o el histograma del MACD cambia de signo. */
export interface SenalIndicador {
  idx: number;
  tipo: 'RSI_SOBRECOMPRA' | 'RSI_SOBREVENTA' | 'MACD_ALCISTA' | 'MACD_BAJISTA';
  /** Cierre de esa vela */
  precio: number;
  /** Valor del indicador en esa vela: el RSI, o el histograma del MACD */
  valor: number;
  motivo: string;
}

/** Cruce de medias reforzado por una señal de indicadores (RSI o MACD) en la misma dirección. fuerza 2 = coinciden RSI y MACD. */
export interface Confluencia {
  /** Vela del cruce de medias */
  idx: number;
  tipo: 'COMPRA' | 'VENTA';
  precio: number;
  fuerza: 1 | 2;
  idxInd: number[];
  motivo: string;
}

export interface Cruce {
  /** Vela de la SEÑAL: la de confirmación (VELAS_CONFIRMACION velas después del cruce, si el cruce se sostuvo) */
  idx: number;
  /** Vela donde las medias se cruzaron de verdad */
  idxCruce: number;
  tipo: 'COMPRA' | 'VENTA';
  precio: number;
  motivo: string;
}

export type Tono = 'POSITIVO' | 'NEGATIVO' | 'NEUTRO';

export interface Noticia {
  idx: number;
  fecha: string; // Día bursátil / asociación a vela (YYYY-MM-DD)
  publicada_en?: string; // Fecha y hora originales; se usan para ordenar titulares
  titular: string;
  tipo: 'RESULTADOS' | 'CALIFICACION' | 'LEGAL' | 'PRODUCTO' | 'DIRECTIVOS' | 'FUSIONES' | 'MACRO';
  tono: Tono;
  impacto: 'ALTO' | 'MEDIO' | 'BAJO';
  fuente: string;
  url?: string; // enlace original, disponible solo si la API lo entrega con http(s)
}

export interface EventoCalendario {
  fecha: string;
  tipo: 'RESULTADOS' | 'FOMC' | 'OPEX' | 'EX_DIVIDENDO';
  etiqueta: string;
}

/** IV real en el dinero (Alpaca, vencimiento mensual más cercano a 30 días) + IV Rank cuando ya hay historia. */
export interface IvReal {
  iv: number; // decimal
  vencimiento: string; // ISO
  contratos: number; // cuántos contratos se promediaron
  spread: number | null; // (ask − bid) / medio promedio de esos contratos, decimal
  diasHistoria: number;
  ivRank: number | null; // 0..100, null con menos de 20 días de historia
  ivPercentil: number | null;
}

/** Un contrato de la cadena real de Alpaca. */
export interface Contrato {
  occ: string;
  tipo: 'CALL' | 'PUT';
  strike: number;
  vence: string; // ISO
  bid: number | null;
  ask: number | null;
  prima: number | null; // precio medio (bid + ask) / 2
  volumen: number | null;
  iv: number | null;
  delta: number | null;
  gamma: number | null;
  theta: number | null; // por día
  vega: number | null; // por 1 punto de IV
}

export interface Dividendo { exDividendo: string; pago: string | null; monto: number | null }

/** Calendario real de la empresa. */
export interface CalendarioEmpresa {
  dividendoProximo: Dividendo | null;
  dividendoUltimo: Dividendo | null;
  opex: string[];
  fomc: string[];
  resultados: { fecha: string; horario: string | null } | null;
}

/** Actividad de opciones (volumen contra open interest). */
/** razones = por qué se marcó (las calcula el backend: volumen vs OI, vs promedio, bloque, prima, vence pronto). */
/** Una razón con su fuente: ESTANDAR = definición/convención del mercado; EQUIPO = calibración nuestra. regla = de dónde sale. */
export interface RazonDetalle { texto: string; fuente: 'ESTANDAR' | 'EQUIPO'; regla: string }
export interface ContratoInusual { occ: string; tipo: 'CALL' | 'PUT'; strike: number; vence: string; volumen: number; openInterest: number; ratio: number | null; primaTotal: number | null; razones: string[]; razonesDetalle?: RazonDetalle[] }
export interface ActividadOpciones {
  volumenCalls: number;
  volumenPuts: number;
  openInterestCalls: number;
  openInterestPuts: number;
  putCall: number | null;
  inusuales: ContratoInusual[];
  totalInusuales: number;
  /** Operaciones individuales de la acción en la sesión (GET /opciones/operaciones); null si no llegaron */
  operaciones?: OperacionesAccion | null;
}

/** Resumen de las operaciones individuales de la acción (muestra de la última hora, feed SIP con 15 min de retraso). */
export interface OperacionesAccion {
  sesion: string;
  nota: string;
  operaciones: number;
  oddLots: number;
  pctOperacionesOdd: number | null;
  pctAccionesOdd: number | null;
  bloques: number;
  mayor: number;
}

/** Fundamentales de los reportes 10-K a la SEC (y el precio de Alpaca). */
export interface Financiero {
  capMercado: number | null; // USD
  pe: number | null;
  deudaEbitda: number | null;
  altmanZ: number | null;
  altmanZona: 'RIESGO' | 'GRIS' | 'SEGURA' | null;
  piotroski: number;
  piotroskiEvaluados: number;
  crecIngresos: number | null;
  margenOperativo: number | null;
  fechaReporte: string;
}

/** Comportamiento de los últimos 2 años (mismas fórmulas que el recomendador del PMCC del backend). */
export interface Historia2a {
  rendimiento: number; // decimal: cambio del precio en 2 años
  caidaMax: number; // decimal negativo: la peor caída desde un máximo
  diasSobreSma200: number; // 0..1: fracción de días con el cierre arriba de su promedio de 200 días
  hv2a: number; // volatilidad histórica anualizada de 2 años
  dias: number; // días con datos
}

/** Nombre, sector y bolsa de la empresa (de la base de empresas). */
export interface PerfilEmpresa {
  ticker: string;
  nombre: string;
  sector: string;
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
  /** IV de Alpaca si se pudo obtener; si no, es la HV20 (volatilidad histórica real), nunca un valor inventado. */
  iv: number;
  ivFuente: 'ALPACA' | 'HV20';
  ivVencimiento: string | null;
  ivRank: number | null;
  ivDiasHistoria: number;
  /** Prima de volatilidad = IV / HV20 (1 = las opciones cuestan lo que la acción se mueve). */
  primaVol: number;
  /** Spread real de las opciones en el dinero (decimal) o null si no hay cadena. */
  spreadOpciones: number | null;
  soportes: Nivel[];
  resistencias: Nivel[];
  posRango: number; // 0 = en soporte, 1 = en resistencia
  tendencia: number; // -1..1
  momentum: number; // -1..1
  cruces: Cruce[];
  senalesInd: SenalIndicador[];
  confluencias: Confluencia[];
  /** Historia de 2 años (null con menos de 400 días de precios). */
  historia: Historia2a | null;
  noticias: Noticia[];
  tonoNoticias: number; // -1..1
  nivelNoticias: 'ALTO' | 'MEDIO' | 'BAJO' | 'SIN_NOTICIAS';
  /** Eventos reales: ex-dividendo, vencimientos mensuales, FOMC y resultados (si hay fuente). */
  calendario: EventoCalendario[];
  /** Días a los próximos resultados (null si no se conoce la fecha). */
  diasAResultados: number | null;
  volUsdM: number;
  /** Open interest total de las opciones en los próximos 60 días (null si no llegó). */
  openInterest: number | null;
  actividad: ActividadOpciones | null;
  calidadLiquidez: number; // 0..100
  financiero: Financiero | null;
  /** Calidad financiera 0..100 (null si no hay datos de la SEC). */
  calidadFinanciera: number | null;
  /** Cadenas reales por vencimiento (ISO) que ya se pidieron. */
  cadenas: Record<string, Contrato[]>;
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
  iv: number; // IV de la pata (la de Alpaca si está cotizada)
  /** true = precio y griegas de la cadena real de Alpaca; false = no hay cotización (valor calculado con Black-Scholes). */
  cotizada: boolean;
  occ?: string;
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
  /** PMCC: vencimiento de la LEAPS (si no viene, la LEAPS de enero a más de un año). */
  venceLargo?: string;
  /** Ratio/Backspread: variante elegida por el recomendador (si no viene, se decide con la volatilidad). */
  variante?: 'RATIO' | 'BACKSPREAD';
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
  /** true si todas las patas tienen precio real de la cadena (solo así se puede guardar y mandar la orden). */
  cotizado: boolean;
  /** Vencimientos cuya cadena todavía no se ha pedido (la pantalla los pide y se recalcula). */
  faltanCadenas: string[];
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
  /** Por qué tiene esa importancia (una línea, en español sencillo). */
  razonPeso: string;
  fuente: string; // de dónde sale el dato, en palabras sencillas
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
  /** true = no llegaron los datos de este core: no cuenta en la compatibilidad. */
  sinDatos?: boolean;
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
  /** true = ningún core activo con datos: se calificó solo con vetos y probabilidad (la compatibilidad no aplica) */
  sinCores?: boolean;
  /** ids de los cores encendidos (con checkbox e importancia > 0); si falta, se consideran todos encendidos */
  coresActivos?: string[];
}

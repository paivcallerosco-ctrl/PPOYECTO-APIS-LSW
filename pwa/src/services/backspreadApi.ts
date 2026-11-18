
/**
 * Servicio HTTP para la estrategia Backspread.
 *
 * Utiliza los endpoints independientes:
 * /api/v2/backspread
 *
 * No utiliza las rutas de Ratio Spread ni las funciones
 * de gestión de posiciones de otras estrategias.
 */

import { fetchConReintento } from './screenerApi';

// ------------------------------------------------------
// Tipos
// ------------------------------------------------------

export type TipoBackspread = 'CALL' | 'PUT';

export interface BackspreadMercado {
  precio_subyacente: number;
  T: number;
  tasa_libre_riesgo: number;
  volatilidad: number;
  dividendos?: number;
}

/**
 * Datos necesarios para analizar, crear o actualizar
 * un Backspread.
 *
 * CALL: K1 < K2
 * PUT:  K1 > K2
 *
 * Ratio fijo: 1 opción corta : 2 opciones largas.
 */
export interface BackspreadInput {
  ticker: string;
  tipo: TipoBackspread;
  k1: number;
  k2: number;
  primas: {
    k1: number;
    k2: number;
  };
  mercado: BackspreadMercado;
}

/**
 * Resultado de una coordenada de la curva P/L.
 */
export interface PuntoCurvaBackspread {
  precio: number;
  pl_vencimiento: number;
  pl_hoy: number;
}

/**
 * Registro guardado en MongoDB.
 */
export interface BackspreadRegistro {
  _id: string;
  ticker: string;
  estrategia: 'BACKSPREAD';
  tipo_opcion: TipoBackspread;
  ratio: {
    corto: number;
    largo: number;
  };
  k1: number;
  k2: number;
  primas: {
    k1: number;
    k2: number;
  };
  mercado: BackspreadMercado;
  createdAt: string;
  updatedAt: string;
}

/**
 * Resultado del análisis cuantitativo.
 *
 * Se mantienen los objetos analisis, piernas y escenarios
 * flexibles hasta conocer todos los campos que devuelve
 * el motor cuantitativo.
 */
export interface ResultadoAnalisisBackspread {
  ticker: string;
  estrategia: 'BACKSPREAD';
  tipo_opcion: TipoBackspread;
  ratio: {
    corto: number;
    largo: number;
  };
  mercado: BackspreadMercado;
  piernas: Record<string, unknown>[];
  analisis: Record<string, unknown>;
  curva: PuntoCurvaBackspread[];
  escenarios: {
    precio: Record<string, unknown>[];
    volatilidad: Record<string, unknown>[];
  };
  avisos: unknown[];
}

/**
 * Respuesta paginada del endpoint GET /backspread.
 */
export interface ListaBackspreads {
  total: number;
  pagina: number;
  limite: number;
  paginas: number;
  backspreads: BackspreadRegistro[];
}

/**
 * Parámetros disponibles para filtrar el listado.
 */
export interface FiltrosBackspread {
  pagina?: number;
  limite?: number;
  ticker?: string;
  tipo_opcion?: TipoBackspread;
}

// ------------------------------------------------------
// ANÁLISIS
// ------------------------------------------------------

/**
 * POST /backspread/analizar
 *
 * Analiza un Backspread sin guardarlo en MongoDB.
 */
export const analizarBackspread = (body: BackspreadInput) =>
  fetchConReintento<ResultadoAnalisisBackspread>(
    '/backspread/analizar',
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
    0
  );

// ------------------------------------------------------
// CREATE
// ------------------------------------------------------

/**
 * POST /backspread
 *
 * Guarda un nuevo Backspread.
 */
export const crearBackspread = (body: BackspreadInput) =>
  fetchConReintento<BackspreadRegistro>(
    '/backspread',
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
    0
  );

// ------------------------------------------------------
// READ - LIST
// ------------------------------------------------------

/**
 * GET /backspread
 *
 * Obtiene los Backspreads guardados con filtros
 * y paginación opcionales.
 */
export const listarBackspreads = (
  filtros: FiltrosBackspread = {},
  signal?: AbortSignal
) => {
  const params = new URLSearchParams();

  if (filtros.pagina !== undefined) {
    params.set('pagina', String(filtros.pagina));
  }

  if (filtros.limite !== undefined) {
    params.set('limite', String(filtros.limite));
  }

  if (filtros.ticker) {
    params.set('ticker', filtros.ticker.trim().toUpperCase());
  }

  if (filtros.tipo_opcion) {
    params.set('tipo_opcion', filtros.tipo_opcion);
  }

  const query = params.toString();

  return fetchConReintento<ListaBackspreads>(
    `/backspread${query ? `?${query}` : ''}`,
    { signal }
  );
};

// ------------------------------------------------------
// READ - ONE
// ------------------------------------------------------

/**
 * GET /backspread/:id
 *
 * Consulta un Backspread por su identificador.
 */
export const obtenerBackspread = (id: string) =>
  fetchConReintento<BackspreadRegistro>(
    `/backspread/${encodeURIComponent(id)}`
  );

// ------------------------------------------------------
// UPDATE
// ------------------------------------------------------

/**
 * PUT /backspread/:id
 *
 * Actualiza un Backspread.
 *
 * El backend requiere enviar todos los campos
 * necesarios para reconstruir y validar el análisis.
 */
export const actualizarBackspread = (
  id: string,
  body: BackspreadInput
) =>
  fetchConReintento<BackspreadRegistro>(
    `/backspread/${encodeURIComponent(id)}`,
    {
      method: 'PUT',
      body: JSON.stringify(body),
    },
    0
  );

// ------------------------------------------------------
// DELETE
// ------------------------------------------------------

export interface ResultadoEliminarBackspread {
  mensaje: string;
  id: string;
}

/**
 * DELETE /backspread/:id
 *
 * Elimina un Backspread guardado.
 */
export const eliminarBackspread = (id: string) =>
  fetchConReintento<ResultadoEliminarBackspread>(
    `/backspread/${encodeURIComponent(id)}`,
    {
      method: 'DELETE',
    },
    0
  );

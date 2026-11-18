// =====================================================================================================
// ARCHIVO: utils/sp500.js  →  LISTA DE EMPRESAS DE RESPALDO DEL RECOMENDADOR
// QUÉ: 30 empresas grandes del S&P 500 con muchas opciones (liquidez) que se analizan si Mongo no tiene lista.
// POR QUÉ estas: son de las más grandes por valor de mercado y las de opciones con más volumen; así siempre
//   hay contratos con buen bid/ask. Se puede cambiar sin tocar código con la etiqueta "sp500_universo" en Mongo.
// =====================================================================================================
// Universo de respaldo para /analisis/preseleccion.
// Si existe la etiqueta "sp500_universo" en Mongo (clave valor: array de tickers),
// preseleccion.service.js la usará en lugar de esta lista.
export const SP500_FALLBACK = [
    'AAPL', 'MSFT', 'GOOGL', 'AMZN', 'NVDA', 'META', 'TSLA', 'BRK.B', 'JPM', 'V',
    'UNH', 'XOM', 'JNJ', 'WMT', 'MA', 'PG', 'HD', 'CVX', 'LLY', 'MRK',
    'ABBV', 'PEP', 'KO', 'AVGO', 'COST', 'DIS', 'WFC', 'MCD', 'CSCO', 'ADBE',
];

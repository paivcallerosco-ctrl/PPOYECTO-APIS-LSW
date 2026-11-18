// Universo de respaldo para /analisis/preseleccion.
// Si existe la etiqueta "sp500_universo" en Mongo (clave valor: array de tickers),
// preseleccion.service.js la usará en lugar de esta lista.
export const SP500_FALLBACK = [
    'AAPL', 'MSFT', 'GOOGL', 'AMZN', 'NVDA', 'META', 'TSLA', 'BRK.B', 'JPM', 'V',
    'UNH', 'XOM', 'JNJ', 'WMT', 'MA', 'PG', 'HD', 'CVX', 'LLY', 'MRK',
    'ABBV', 'PEP', 'KO', 'AVGO', 'COST', 'DIS', 'WFC', 'MCD', 'CSCO', 'ADBE',
];

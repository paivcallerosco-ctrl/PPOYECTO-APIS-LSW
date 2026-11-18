// Sondeo: ¿Alpaca entrega contratos de opciones YA VENCIDOS y su precio de aquel día?
// Uso:  npm run probar:historial -- TSLA 2024-06-14
// (ticker y fecha opcionales; la fecha es el día de una señal pasada). No imprime las llaves.
import config from '../src/config/config.js';

const [, , TICKER = 'TSLA', FECHA = '2024-06-14'] = process.argv;
const H = {
    'APCA-API-KEY-ID': config.ALPACA_KEY_ID,
    'APCA-API-SECRET-KEY': config.ALPACA_SECRET_KEY,
    accept: 'application/json',
};

const get = async (base, ruta, params) => {
    const url = `${base}${ruta}?${new URLSearchParams(params)}`;
    const r = await fetch(url, { headers: H });
    const texto = await r.text();
    let json = null;
    try { json = JSON.parse(texto); } catch { /* texto plano */ }
    return { status: r.status, json, texto: texto.slice(0, 300) };
};

const sumar = (f, dias) => {
    const d = new Date(`${f}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + dias);
    return d.toISOString().slice(0, 10);
};

(async () => {
    if (!config.ALPACA_KEY_ID || !config.ALPACA_SECRET_KEY) {
        console.log('✘ Faltan ALPACA_KEY_ID / ALPACA_SECRET_KEY en el .env'); process.exit(1);
    }
    console.log(`Ticker ${TICKER} · señal del ${FECHA}\n`);

    // 1) Contratos vencidos que vencían entre 1 y 45 días después de la señal
    const c = await get(config.ALPACA_TRADING_URL, '/v2/options/contracts', {
        underlying_symbols: TICKER,
        status: 'inactive',
        expiration_date_gte: sumar(FECHA, 7),
        expiration_date_lte: sumar(FECHA, 45),
        type: 'call',
        limit: '1000',
    });
    const lista = c.json?.option_contracts || [];
    console.log(`1) contratos vencidos: HTTP ${c.status} · ${lista.length} encontrados`);
    if (!lista.length) { console.log('   ', c.texto); console.log('\n→ RESULTADO: NO jala (sin contratos vencidos). Usar opción 1.'); return; }

    // 2) Tomar el strike más cercano al precio de la señal (usamos la mediana de strikes como proxy)
    const strikes = lista.map((x) => Number(x.strike_price)).sort((a, b) => a - b);
    const objetivo = strikes[Math.floor(strikes.length / 2)];
    const elegido = lista.reduce((a, b) =>
        Math.abs(Number(b.strike_price) - objetivo) < Math.abs(Number(a.strike_price) - objetivo) ? b : a);
    console.log(`   ejemplo: ${elegido.symbol} · strike ${elegido.strike_price} · vence ${elegido.expiration_date}`);

    // 3) Precio de ese contrato el día de la señal
    const b = await get(config.ALPACA_DATA_URL, '/v1beta1/options/bars', {
        symbols: elegido.symbol,
        timeframe: '1Day',
        start: sumar(FECHA, -3),
        end: sumar(FECHA, 3),
    });
    const barras = b.json?.bars?.[elegido.symbol] || [];
    console.log(`2) barras de ese contrato: HTTP ${b.status} · ${barras.length} barras`);
    barras.forEach((x) => console.log(`   ${x.t.slice(0, 10)}  O ${x.o}  H ${x.h}  L ${x.l}  C ${x.c}  vol ${x.v}`));

    console.log(barras.length
        ? '\n→ RESULTADO: SÍ jala. Se puede mostrar contrato exacto + prima real del día.'
        : `\n→ RESULTADO: contratos sí, precios NO (${b.texto}). Usar opción 1.`);
})().catch((e) => { console.log('✘ Error:', e.message); process.exit(1); });

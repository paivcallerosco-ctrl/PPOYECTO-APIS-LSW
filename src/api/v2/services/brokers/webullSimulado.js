// =====================================================================================================
// ARCHIVO: services/brokers/webullSimulado.js  →  WEBULL DE MENTIRA PARA PROBAR SIN CUENTA
// TODO LO DE AQUÍ ES INVENTADO: precios, velas, opciones y órdenes. Solo sirve para probar x-broker: webull.
// =====================================================================================================
// Webull SIMULADO dentro del backend: si en el .env NO hay WEBULL_APP_KEY / WEBULL_APP_SECRET, al arrancar el servidor
// se levanta un "Webull de mentira" en http://127.0.0.1:5399 y el adaptador de Webull se apunta a él.
// Así x-broker: webull funciona SIN cuenta ni llaves (precios, velas, opciones, cuenta y órdenes inventados).
// Las órdenes viven en memoria: quedan SUBMITTED y a los 5 s pasan a FILLED. Al reiniciar el backend se borran.
//   - Con llaves reales en el .env → no hace nada (se usa Webull de verdad).
//   - WEBULL_SIMULADO=false en el .env → no se levanta (Webull responderá 503 "no está configurado").
//   - WEBULL_SIMULADO_PUERTO → otro puerto (por defecto 5399). WEBULL_SIMULADO_LOG=true → imprime cada petición.
// Solo se importa desde src/index.js (el arranque del servidor), nunca en las pruebas.
import http from 'node:http';
import crypto from 'node:crypto';
import config from '../../../../config/config.js';

// PUERTO 5399 [Equipo]: un puerto libre cualquiera. SEG_PARA_LLENAR 5: las órdenes se "llenan" a los 5 segundos.
const PUERTO = Number(process.env.WEBULL_SIMULADO_PUERTO) || 5399;

const CUENTA = 'WB-SIMULADO-1';
const SEG_PARA_LLENAR = 5;

// ---------- Precios inventados, siempre los mismos para el mismo ticker ----------
// semilla: convierte el ticker en un número (hash × 31, como en Java) para que el mismo ticker dé siempre los mismos precios.
// aleatorio: generador "congruencial lineal" [Estándar, Numerical Recipes]: s = s × 1664525 + 1013904223; ÷ 2^32 → 0 a 1.
const semilla = (t) => [...t].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
const aleatorio = (s) => () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
const DIA = 86400e3;
const memoriaBarras = new Map();
// barrasDe: ~520 días de velas sin sábados ni domingos. Precio inicial entre $20 y $400; cada día cambia hasta ±1.75 %
//   ((r − 0.49) × 0.035, con un pequeño sesgo hacia arriba). Volumen entre 2 y 10 millones.
const barrasDe = (ticker) => {
  const hoy = new Date().toISOString().slice(0, 10);
  const guardado = memoriaBarras.get(ticker);
  if (guardado?.dia === hoy) return guardado.barras;
  const r = aleatorio(semilla(ticker));
  let p = 20 + r() * 380;
  const barras = [];
  const d = new Date(Date.now() - 520 * DIA);
  while (d.getTime() <= Date.now()) {
    if (![0, 6].includes(d.getUTCDay())) {
      const o = p;
      p = Math.max(1, p * (1 + (r() - 0.49) * 0.035));
      barras.push({ time: `${d.toISOString().slice(0, 10)}T00:00:00Z`, open: +o.toFixed(2), high: +(Math.max(o, p) * (1 + r() * 0.012)).toFixed(2),
        low: +(Math.min(o, p) * (1 - r() * 0.012)).toFixed(2), close: +p.toFixed(2), volume: Math.round(2e6 + r() * 8e6) });
    }
    d.setTime(d.getTime() + DIA);
  }
  memoriaBarras.set(ticker, { dia: hoy, barras });
  return barras;
};
const precio = (t) => barrasDe(t).at(-1).close;

// ---------- Opciones: Black-Scholes con IV fija por ticker ----------
// fn: la misma aproximación de la normal acumulada (Abramowitz y Stegun) que usa cadenaCompleta.js. bs: Black-Scholes con r = 4 %.
const fn = (x) => { const t = 1 / (1 + 0.2316419 * Math.abs(x)); const d = 0.3989423 * Math.exp(-x * x / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return x > 0 ? 1 - p : p; };
const bs = (S, K, años, iv, call) => {
  const T = Math.max(años, 1 / 365); const r = 0.04; const v = iv * Math.sqrt(T);
  const d1 = (Math.log(S / K) + (r + iv * iv / 2) * T) / v; const d2 = d1 - v;
  const pr = call ? S * fn(d1) - K * Math.exp(-r * T) * fn(d2) : K * Math.exp(-r * T) * fn(-d2) - S * fn(-d1);
  const pdf = Math.exp(-d1 * d1 / 2) / Math.sqrt(2 * Math.PI);
  return { precio: Math.max(pr, 0.01), delta: call ? fn(d1) : fn(d1) - 1, gamma: pdf / (S * v), vega: S * pdf * Math.sqrt(T) / 100,
    theta: (-(S * pdf * iv) / (2 * Math.sqrt(T)) - (call ? 1 : -1) * r * K * Math.exp(-r * T) * fn(call ? d2 : -d2)) / 365 };
};
// ivDe: IV inventada fija por ticker, entre 22 % y 61 % (0.22 + 0 a 0.39).
const ivDe = (t) => 0.22 + (semilla(t) % 40) / 100;
const occ = (t, fecha, tipo, k) => `${t}${fecha.slice(2, 4)}${fecha.slice(5, 7)}${fecha.slice(8, 10)}${tipo[0]}${String(Math.round(k * 1000)).padStart(8, '0')}`;
const leerOcc = (s) => { const m = /^([A-Z.]+)(\d{2})(\d{2})(\d{2})([CP])(\d{8})$/.exec(s); if (!m) return null;
  return { t: m[1], fecha: `20${m[2]}-${m[3]}-${m[4]}`, tipo: m[5] === 'C' ? 'CALL' : 'PUT', k: Number(m[6]) / 1000 }; };
// viernes: los próximos 10 viernes (los vencimientos semanales inventados).
const viernes = () => { const out = []; const d = new Date(); d.setUTCHours(0, 0, 0, 0);
  while (out.length < 10) { d.setUTCDate(d.getUTCDate() + 1); if (d.getUTCDay() === 5) out.push(d.toISOString().slice(0, 10)); } return out; };
// contratos: separación entre strikes según el precio: < $25 → 0.50, < $100 → 1, < $250 → 2.50, si no → 5.
//   Strikes del 70 % al 130 % del precio.
const contratos = (t, q) => {
  const S = precio(t); const paso = S < 25 ? 0.5 : S < 100 ? 1 : S < 250 ? 2.5 : 5;
  const out = [];
  for (const f of viernes()) {
    if (q.start_date && f < q.start_date) continue;
    if (q.end_date && f > q.end_date) continue;
    for (let k = Math.ceil(S * 0.7 / paso) * paso; k <= S * 1.3; k += paso) {
      if (q.strike_price_gte && k < Number(q.strike_price_gte)) continue;
      if (q.strike_price_lte && k > Number(q.strike_price_lte)) continue;
      for (const tipo of ['CALL', 'PUT']) if (!q.option_type || q.option_type === tipo) out.push({ symbol: occ(t, f, tipo, +k.toFixed(2)), underlying_symbol: t, option_type: tipo, strike_price: String(+k.toFixed(2)), expire_date: f });
    }
  }
  return out;
};
// snapOpcion: bid/ask = precio ± 4 % (mínimo 1 centavo).
const snapOpcion = (s) => {
  const o = leerOcc(s); if (!o) return null;
  const S = precio(o.t); const años = (new Date(`${o.fecha}T20:00:00Z`) - Date.now()) / (365 * DIA);
  const g = bs(S, o.k, años, ivDe(o.t), o.tipo === 'CALL');
  const sp = Math.max(0.01, g.precio * 0.04);
  return { symbol: s, price: +g.precio.toFixed(2), bid: +(g.precio - sp).toFixed(2), ask: +(g.precio + sp).toFixed(2), delta: +g.delta.toFixed(4),
    gamma: +g.gamma.toFixed(5), theta: +g.theta.toFixed(4), vega: +g.vega.toFixed(4), implied_volatility: ivDe(o.t), volume: 100 + (semilla(s) % 5000) };
};

// ---------- Órdenes y posiciones en memoria ----------
const ordenes = new Map(); // client_order_id → orden
const llenar = (o) => {
  if (o.status !== 'SUBMITTED' || Date.now() - o.creada < SEG_PARA_LLENAR * 1000) return;
  o.status = 'FILLED'; o.filled_quantity = o.quantity;
  o.filled_price = o.limit_price ?? (o.legs ? (snapOpcion(o.legs[0].symbol_occ)?.price ?? 1) : precio(o.symbol));
};
const todas = () => { for (const o of ordenes.values()) llenar(o); return [...ordenes.values()].sort((a, b) => b.creada - a.creada); };
const publica = ({ creada, ...o }) => ({ ...o, create_time: new Date(creada).toISOString() });
const posiciones = () => {
  const m = new Map();
  for (const o of todas().filter((x) => x.status === 'FILLED')) {
    const piezas = o.legs ? o.legs.map((l) => ({ symbol: l.symbol_occ, side: l.side, q: Number(l.quantity) * Number(o.quantity), opcion: true, k: l }))
      : [{ symbol: o.symbol, side: o.side, q: Number(o.quantity), opcion: false }];
    for (const p of piezas) {
      const x = m.get(p.symbol) ?? { cantidad: 0, opcion: p.opcion, costo: Number(o.filled_price) };
      x.cantidad += p.side === 'SELL' ? -p.q : p.q; m.set(p.symbol, x);
    }
  }
  return [...m].filter(([, x]) => x.cantidad !== 0).map(([symbol, x]) => {
    const actual = x.opcion ? snapOpcion(symbol)?.price ?? 0 : precio(symbol);
    const mult = x.opcion ? 100 : 1;
    return { symbol, instrument_type: x.opcion ? 'OPTION' : 'EQUITY', quantity: String(Math.abs(x.cantidad)), side: x.cantidad < 0 ? 'SHORT' : 'LONG',
      cost_price: String(x.costo), last_price: String(actual), market_value: String(+(actual * x.cantidad * mult).toFixed(2)),
      unrealized_profit_loss: String(+((actual - x.costo) * x.cantidad * mult).toFixed(2)) };
  });
};

// ---------- Servidor ----------
const json = (res, status, cuerpo) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(cuerpo)); };
const simbolos = (q) => String(q.get('symbols') ?? q.get('symbol') ?? '').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);


const manejador = (req, res) => {
  let texto = '';
  req.on('data', (c) => { texto += c; });
  req.on('end', () => {
    try {
      const u = new URL(req.url, 'http://x'); const q = u.searchParams; const ruta = u.pathname;
      const body = texto ? JSON.parse(texto) : {};
      if (!req.headers['x-signature'] && ruta !== '/openapi/config') return json(res, 401, { message: 'Falta la firma (x-signature).' });
      if (process.env.WEBULL_SIMULADO_LOG === 'true') console.log('Webull SIMULADO:', req.method, ruta);

      if (ruta === '/openapi/config') return json(res, 200, { token_check_enabled: false });
      if (ruta === '/trading/accounts/list') return json(res, 200, [{ account_id: CUENTA, account_type: 'MARGIN' }]);
      if (ruta === '/trading/assets/balances/get') {
        const valor = posiciones().reduce((s, p) => s + Number(p.market_value), 0);
        return json(res, 200, { account_currency_assets: [{ currency: 'USD', buying_power: '100000', option_buying_power: '50000', cash_balance: '100000', net_liquidation_value: String(+(100000 + valor).toFixed(2)), total_market_value: String(+valor.toFixed(2)) }] });
      }
      if (ruta === '/trading/assets/positions/list') return json(res, 200, { holdings: posiciones() });
      if (ruta === '/market-data/stocks/snapshots/list') return json(res, 200, simbolos(q).map((s) => ({ symbol: s, price: String(precio(s)) })));
      if (ruta === '/market-data/stocks/bars/list') {
        const n = Math.max(1, Number(body.count) || 200);
        return json(res, 200, (body.symbols ?? []).map((s) => ({ symbol: String(s).toUpperCase(), result: barrasDe(String(s).toUpperCase()).slice(-n) })));
      }
      if (ruta === '/market-data/news/stock-news/list') {
        const t = simbolos(q)[0] ?? 'SPY';
        return json(res, 200, [{ id: `sim-${t}`, title: `${t}: noticia de prueba del Webull simulado`, summary: 'Texto inventado para probar.', source: 'Webull simulado', publish_time: Date.now() - 2 * 3600e3 }]);
      }
      if (ruta === '/trading/instruments/options/contracts/list') {
        const t = String(q.get('underlying_symbols') ?? '').toUpperCase();
        return json(res, 200, contratos(t, Object.fromEntries(q)));
      }
      if (ruta === '/market-data/options/snapshots/list') return json(res, 200, simbolos(q).map(snapOpcion).filter(Boolean));

      if (ruta === '/trading/orders/place') {
        const n = (body.new_orders ?? [])[0] ?? {};
        const id = String(n.client_order_id ?? crypto.randomUUID());
        if (ordenes.has(id)) return json(res, 409, { message: `Ya existe la orden ${id}.` });
        const legs = n.legs?.map((l) => ({ ...l, symbol_occ: occ(l.symbol, l.option_expire_date.slice(0, 10), l.option_type, Number(l.strike_price)) }));
        ordenes.set(id, { client_order_id: id, order_id: `SIM${ordenes.size + 1}`, symbol: n.symbol ?? n.legs?.[0]?.symbol ?? null, side: n.side, order_type: n.order_type,
          quantity: n.quantity, filled_quantity: '0', limit_price: n.limit_price ?? null, status: 'SUBMITTED', legs, creada: Date.now() });
        return json(res, 200, { client_order_id: id, order_id: ordenes.get(id).order_id, status: 'SUBMITTED' });
      }
      if (ruta === '/trading/orders/get') { todas(); const o = ordenes.get(q.get('client_order_id')); return o ? json(res, 200, publica(o)) : json(res, 404, { message: 'Orden no encontrada.' }); }
      if (ruta === '/trading/orders/cancel') {
        todas(); const o = ordenes.get(String(body.client_order_id));
        if (!o) return json(res, 404, { message: 'Orden no encontrada.' });
        if (o.status === 'SUBMITTED') o.status = 'CANCELLED';
        return json(res, 200, { client_order_id: o.client_order_id, status: o.status });
      }
      if (ruta === '/trading/orders/open-orders/list') return json(res, 200, { orders: todas().filter((o) => o.status === 'SUBMITTED').map(publica) });
      if (ruta === '/trading/orders/historical-orders/list') return json(res, 200, { orders: todas().map(publica) });

      return json(res, 404, { message: `El simulador no tiene ${req.method} ${ruta}.` });
    } catch (e) {
      console.error(e); json(res, 400, { message: 'Petición inválida al simulador.' });
    }
  });
};

export const activarWebullSimulado = () => {
  if (config.WEBULL_APP_KEY && config.WEBULL_APP_SECRET) return false; // hay llaves: Webull de verdad
  if (String(process.env.WEBULL_SIMULADO ?? '').toLowerCase() === 'false') return false;
  const url = `http://127.0.0.1:${PUERTO}`;
  Object.assign(config, {
    WEBULL_APP_KEY: 'simulado', WEBULL_APP_SECRET: 'simulado', WEBULL_API_URL: url, WEBULL_DATA_URL: undefined,
    WEBULL_PERMITIR_REAL: true, // la URL no dice "sandbox", pero apunta a esta misma PC, no a Webull
    WEBULL_ACCOUNT_ID: CUENTA, WEBULL_PAUSA_MS: 0, WEBULL_SIMULADO: true,
  });
  const servidor = http.createServer(manejador);
  servidor.on('error', (e) => {
    if (e.code === 'EADDRINUSE') console.warn(`Webull SIMULADO: el puerto ${PUERTO} ya está ocupado (¿otro simulador corriendo?). Se usa ese.`);
    else console.error('Webull SIMULADO no pudo arrancar:', e.message);
  });
  servidor.listen(PUERTO, '127.0.0.1', () => console.log(`Webull SIMULADO activo en ${url} (no hay llaves de Webull en el .env). x-broker: webull ya funciona.`));
  servidor.unref();
  return true;
};

activarWebullSimulado();

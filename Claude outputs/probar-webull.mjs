// Prueba de conexión con Webull (sandbox) usando las llaves del .env, SIN levantar la API.
// Uso (desde la raíz del repo):   node scripts/probar-webull.mjs
// Lee WEBULL_API_URL, WEBULL_APP_KEY, WEBULL_APP_SECRET y WEBULL_ACCOUNT_ID del .env. No imprime las llaves.
// Hace 4 pasos y dice cuál falla:
//   1. GET  /openapi/config                      → ¿Webull responde y pide token?
//   2. GET  /trading/accounts/list               → ¿la firma y las llaves son válidas?
//   3. POST /auth/tokens/create (solo si hace falta) → token del sandbox (en sandbox queda NORMAL sin aprobar en la app)
//   4. GET  /market-data/stocks/snapshots/list   → precio de AAPL (el sandbox solo da datos de AAPL)
// La firma es la misma de src/api/v2/services/brokers/webull.adapter.js (HMAC-SHA256 del SDK oficial).
import crypto from 'node:crypto';
import dotenv from 'dotenv';

dotenv.config();

const BASE = String(process.env.WEBULL_API_URL || 'https://api.sandbox.webull.com').trim().replace(/\/+$/, '');
const KEY = process.env.WEBULL_APP_KEY;
const SECRET = process.env.WEBULL_APP_SECRET;
const CUENTA = process.env.WEBULL_ACCOUNT_ID;

if (!KEY || !SECRET) {
  console.error('Faltan WEBULL_APP_KEY o WEBULL_APP_SECRET en el .env.');
  process.exit(1);
}
if (!/sandbox|127\.0\.0\.1|localhost/i.test(BASE)) {
  console.error(`WEBULL_API_URL (${BASE}) no es un sandbox. Esta prueba solo corre contra el sandbox.`);
  process.exit(1);
}

const codificar = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const firmar = ({ host, ruta, query = {}, cuerpo = null }) => {
  const headers = {
    'x-app-key': KEY,
    'x-timestamp': new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    'x-signature-version': '1.0',
    'x-signature-algorithm': 'HMAC-SHA256',
    'x-signature-nonce': crypto.randomUUID(),
  };
  const params = { ...headers, host };
  for (const [k, v] of Object.entries(query)) params[k] = params[k] !== undefined ? `${params[k]}&${v}` : String(v);
  let texto = `${ruta}&${Object.keys(params).sort().map((k) => `${k}=${params[k]}`).join('&')}`;
  if (cuerpo !== null) texto += `&${crypto.createHash('sha256').update(cuerpo, 'utf8').digest('hex').toUpperCase()}`;
  const firma = crypto.createHmac('sha256', `${SECRET}&`).update(codificar(texto), 'utf8').digest('base64');
  return { ...headers, 'x-signature': firma };
};

let token = null;
const pedir = async (metodo, ruta, { query = {}, body } = {}) => {
  const url = new URL(`${BASE}${ruta}`);
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, String(v));
  const cuerpo = body === undefined ? null : JSON.stringify(body);
  const res = await fetch(url, {
    method: metodo,
    headers: {
      ...firmar({ host: url.host, ruta, query, cuerpo }),
      'x-version': 'v3',
      Accept: 'application/json',
      ...(cuerpo !== null ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { 'x-access-token': token } : {}),
    },
    body: cuerpo ?? undefined,
    signal: AbortSignal.timeout(15000),
  });
  const texto = await res.text();
  let datos = texto;
  try { datos = JSON.parse(texto); } catch { /* texto plano */ }
  return { status: res.status, datos };
};

const corto = (x) => {
  const s = typeof x === 'string' ? x : JSON.stringify(x);
  return s.length > 400 ? `${s.slice(0, 400)}…` : s;
};
const paso = (n, nombre, r) => console.log(`${r.status >= 200 && r.status < 300 ? 'OK ' : 'MAL'} ${n}. ${nombre} → HTTP ${r.status}\n    ${corto(r.datos)}\n`);

console.log(`Probando Webull en ${BASE} (cuenta ${CUENTA ? 'del .env' : 'no indicada: se usa la primera'})\n`);
try {
  const cfg = await pedir('GET', '/openapi/config');
  paso(1, 'Configuración (/openapi/config)', cfg);

  let cuentas = await pedir('GET', '/trading/accounts/list');
  if ((cuentas.status === 401 || cuentas.status === 403) || cfg.datos?.token_check_enabled === true) {
    const t = await pedir('POST', '/auth/tokens/create', { body: {} });
    paso(3, 'Crear token (/auth/tokens/create)', t);
    token = t.datos?.token ?? null;
    if (token) console.log(`    Estado del token: ${t.datos?.status ?? 'desconocido'} (en sandbox debe ser NORMAL)\n`);
    cuentas = await pedir('GET', '/trading/accounts/list');
  }
  paso(2, 'Cuentas (/trading/accounts/list)', cuentas);

  const snap = await pedir('GET', '/market-data/stocks/snapshots/list', { query: { symbols: 'AAPL', category: 'US_STOCK' } });
  paso(4, 'Precio de AAPL (/market-data/stocks/snapshots/list)', snap);

  const ok = [cuentas, snap].every((r) => r.status >= 200 && r.status < 300);
  console.log(ok
    ? 'Listo: Webull respondió. Reinicia la API y en la PWA elige Broker = Webull (usa AAPL: el sandbox solo da datos de AAPL).'
    : 'Algo falló: copia esta salida completa (no trae tus llaves) y mándamela.');
  if (token) console.log('Nota: este sandbox pidió token. Si la API responde 401, avísame: hay que activar el token en el adaptador.');
} catch (e) {
  console.error(`No se pudo conectar con ${BASE}: ${e.message}`);
  process.exit(1);
}

// Instala en TU copia del proyecto, sin reemplazar tus archivos:
//   - panel de la PWA: combo de broker (Alpaca / Webull / IBKR), combo de base de datos (Supabase / Mongo) y botón Registrarse
//   - backend: GET /brokers, POST /registro (público) y Webull SIMULADO automático cuando no hay llaves de Webull
//   node aplicar-todo.mjs            → solo REVISA y dice qué cambiaría (no toca nada)
//   node aplicar-todo.mjs --aplicar  → hace los cambios
// Cada cambio revisa primero que el archivo tenga lo esperado; si no cuadra, ese cambio se salta y lo avisa.
// Para deshacer: git restore <archivo> (y borrar los archivos nuevos).
import fs from 'node:fs';
import path from 'node:path';

const APLICAR = process.argv.includes('--aplicar');
const raiz = process.cwd();
const ruta = (...p) => path.join(raiz, ...p);
const leer = (p) => (fs.existsSync(ruta(p)) ? fs.readFileSync(ruta(p), 'utf8') : null);
const cambios = []; // { archivo, texto, nota }
const avisos = [];
const ok = [];

if (!fs.existsSync(ruta('package.json')) || !fs.existsSync(ruta('pwa'))) {
  console.error('Corre este script desde la RAÍZ del proyecto (la carpeta que tiene package.json y pwa/).');
  process.exit(1);
}

// Respeta el salto de línea del archivo (Windows usa \r\n)
const eol = (t) => (t.includes('\r\n') ? '\r\n' : '\n');

// ---------- 0) Archivos nuevos del zip ----------
for (const f of ['pwa/src/broker/broker.ts', 'pwa/src/broker/instalar.tsx', 'src/api/v1/services/brokersEstado.service.js',
  'src/api/v1/controllers/brokersEstado.controller.js', 'src/api/v1/routes/brokersEstado.routes.js',
  'src/api/v1/services/registro.service.js', 'src/api/v1/controllers/registro.controller.js', 'src/api/v1/routes/registro.routes.js',
  'src/api/v1/services/brokers/webullSimulado.js']) {
  if (!fs.existsSync(ruta(f))) avisos.push(`Falta ${f}: descomprime el zip en la raíz del proyecto antes de correr el script.`);
}
if (avisos.length) { avisos.forEach((a) => console.error('✗ ' + a)); process.exit(1); }

// ---------- 1) PWA: una línea al inicio de main.tsx ----------
{
  const f = 'pwa/src/main.tsx';
  const t = leer(f);
  if (t === null) avisos.push(`${f} no existe: no se pudo activar el combo.`);
  else if (t.includes("./broker/instalar")) ok.push(`${f}: ya tenía el combo.`);
  else cambios.push({ archivo: f, texto: `import './broker/instalar'; // combo de broker (Alpaca / Webull / IBKR)${eol(t)}` + t, nota: 'se agrega 1 línea al inicio' });
}

// ---------- 2) PWA: quitar los 2 archivos de la entrega anterior (si son los míos) ----------
for (const [f, marca] of [['pwa/src/components/BrokerSelector.tsx', 'FIC: Combo para cambiar de broker'], ['pwa/src/services/broker.ts', 'FIC: Broker activo de la PWA']]) {
  const t = leer(f);
  if (t !== null && t.includes(marca)) cambios.push({ archivo: f, borrar: true, nota: 'archivo de la entrega anterior, ya no se usa (se borra)' });
}

// ---------- 3) Backend: ruta GET /brokers en routes/index.js ----------
{
  const f = 'src/api/v1/routes/index.js';
  let t = leer(f);
  if (t === null) avisos.push(`${f} no existe.`);
  else if (t.includes('brokersEstado')) ok.push(`${f}: ya tenía /brokers.`);
  else {
    const n = eol(t);
    const lineas = t.split(n);
    const ultimaImport = lineas.reduce((i, l, k) => (/^import\s.+from\s+['"].+['"];?\s*$/.test(l) ? k : i), -1);
    const conRec = lineas.findIndex((l) => /router\.use\(\s*['"]\/recomendaciones['"]/.test(l));
    const conCtx = lineas.findIndex((l) => /router\.use\(\s*contexto\s*\)/.test(l));
    const donde = conRec >= 0 ? conRec : conCtx;
    if (ultimaImport < 0 || donde < 0) avisos.push(`${f}: no encontré dónde poner la ruta (no se tocó). Mándame este archivo.`);
    else {
      const sangria = lineas[donde].match(/^\s*/)[0];
      lineas.splice(donde + 1, 0, `${sangria}router.use('/brokers', brokersEstadoRoutes); // combo de broker de la PWA`);
      lineas.splice(ultimaImport + 1, 0, "import brokersEstadoRoutes from './brokersEstado.routes.js';");
      cambios.push({ archivo: f, texto: lineas.join(n), nota: 'se agregan 2 líneas (import y router.use)' });
    }
  }
}


// ---------- 3b) Backend: POST /registro ANTES de pedir token (router.use(contexto) → aquí → protegerEscrituras) ----------
{
  const f = 'src/api/v1/routes/index.js';
  const pendiente = cambios.find((c) => c.archivo === f);
  const t = pendiente ? pendiente.texto : leer(f);
  if (t !== null && t.includes('registroRoutes')) ok.push(`${f}: ya tenía /registro.`);
  else if (t !== null) {
    const n = eol(t);
    const lineas = t.split(n);
    const ultimaImport = lineas.reduce((i, l, k) => (/^import\s.+from\s+['"].+['"];?\s*$/.test(l) ? k : i), -1);
    let donde = lineas.findIndex((l) => /router\.use\(\s*contexto\s*\)/.test(l));
    let antes = false;
    if (donde < 0) { donde = lineas.findIndex((l) => /router\.use\(\s*protegerEscrituras\s*\)/.test(l)); antes = true; }
    if (ultimaImport < 0 || donde < 0) avisos.push(`${f}: no encontré router.use(contexto) para poner /registro (no se tocó). Mándame este archivo.`);
    else {
      const sangria = lineas[donde].match(/^\s*/)[0];
      lineas.splice(antes ? donde : donde + 1, 0, `${sangria}router.use('/registro', registroRoutes); // registro público (sin token), x-database elige la base`);
      lineas.splice(ultimaImport + 1, 0, "import registroRoutes from './registro.routes.js';");
      if (pendiente) { pendiente.texto = lineas.join(n); pendiente.nota += ' + 2 líneas para /registro'; }
      else cambios.push({ archivo: f, texto: lineas.join(n), nota: 'se agregan 2 líneas para POST /registro' });
    }
  }
}

// ---------- 3c) Backend: Webull simulado al arrancar el servidor (src/index.js) ----------
{
  const f = 'src/index.js';
  const t = leer(f);
  if (t === null) avisos.push(`${f} no existe: el Webull simulado no se activará solo.`);
  else if (t.includes('webullSimulado')) ok.push(`${f}: ya activaba el Webull simulado.`);
  else {
    const n = eol(t);
    const lineas = t.split(n);
    const ultimaImport = lineas.reduce((i, l, k) => (/^import\s.+['"];?\s*$/.test(l) ? k : i), -1);
    if (ultimaImport < 0) avisos.push(`${f}: no tiene imports como esperaba (no se tocó). Mándame este archivo.`);
    else {
      lineas.splice(ultimaImport + 1, 0, "import './api/v1/services/brokers/webullSimulado'; // sin llaves de Webull → Webull simulado");
      cambios.push({ archivo: f, texto: lineas.join(n), nota: 'se agrega 1 línea: Webull simulado cuando no hay llaves' });
    }
  }
}

// ---------- 4) Backend: ¿existe el adaptador de Webull? ----------
{
  const idx = leer('src/api/v1/services/brokers/index.js') ?? '';
  if (!fs.existsSync(ruta('src/api/v1/services/brokers/webull.adapter.js')) || !/webull/.test(idx)) {
    avisos.push('Tu backend no tiene el adaptador de Webull registrado: el combo saldrá, pero con Webull la API dirá "Broker no soportado".');
  }
  if (!/ibkr/.test(idx)) avisos.push('Tu backend no tiene IBKR registrado: si eliges IBKR la API dirá "Broker no soportado" (Alpaca y Webull no se afectan).');
}

// ---------- 5) Backend: memoria de recomendaciones separada por broker ----------
{
  const f = 'src/api/v1/services/recomendaciones.service.js';
  let t = leer(f);
  if (t === null) avisos.push(`${f} no existe.`);
  else if (t.includes('memoriaDe(')) ok.push(`${f}: ya tenía la memoria por broker.`);
  else {
    const n = eol(t);
    let s = t.replace(/\r\n/g, '\n');
    const pares = [
      ["import { getBroker } from './brokers/index.js';",
       "import { getBroker } from './brokers/index.js';\nimport { obtenerContexto } from '../../../middlewares/contexto.middleware.js';"],
      [/let memoria = null;[^\n]*\nlet enCurso = null;[^\n]*\nlet ultimoError = null;[^\n]*\n/,
       "// La memoria va POR BROKER (cabecera x-broker): lo calculado con Alpaca no se le muestra a quien pidió Webull.\n"
       + "const brokerPedido = () => String(obtenerContexto().broker ?? 'alpaca').trim().toLowerCase() || 'alpaca';\n"
       + "const memorias = new Map(); // broker → { memoria, enCurso, ultimoError }\n"
       + "const memoriaDe = (broker = brokerPedido()) => {\n"
       + "    if (!memorias.has(broker)) memorias.set(broker, { memoria: null, enCurso: null, ultimoError: null });\n"
       + "    return memorias.get(broker);\n"
       + "};\n"],
      [/const actualizar = \(\) => \{\n    if \(!enCurso\) \{\n        enCurso = calcular\(\)\n            \.then\(\(r\) => \{\n                memoria = r;\n                ultimoError = null;\n                return r;\n            \}\)\n            \.catch\(\(error\) => \{ ultimoError = error; throw error; \}\)\n            \.finally\(\(\) => \{ enCurso = null; \}\);\n    \}\n\n    return enCurso;\n\};/,
       "const actualizar = () => {\n    const m = memoriaDe();\n    if (!m.enCurso) {\n        m.enCurso = calcular()\n            .then((r) => {\n                m.memoria = r;\n                m.ultimoError = null;\n                return r;\n            })\n            .catch((error) => { m.ultimoError = error; throw error; })\n            .finally(() => { m.enCurso = null; });\n    }\n\n    return m.enCurso;\n};"],
      [/(\n\s*)if \(!memoria \|\| refrescar\) return \{ \.\.\.\(await actualizar\(\)\), desde_memoria: false \};\n/,
       "$1const m = memoriaDe();\n    if (!m.memoria || refrescar) return { ...(await actualizar()), desde_memoria: false };\n    const { memoria } = m;\n"],
      ["actualizando: Boolean(enCurso),", "actualizando: Boolean(m.enCurso),"],
      ["...(ultimoError && {", "...(m.ultimoError && {"],
    ];
    let falla = null;
    for (const [a, b] of pares) {
      const cuantas = typeof a === 'string' ? s.split(a).length - 1 : (s.match(new RegExp(a.source, 'g')) ?? []).length;
      if (cuantas !== 1) { falla = typeof a === 'string' ? a : a.source.slice(0, 50); break; }
      s = s.replace(a, b);
    }
    // Modo EMPRESA (si existe): la clave de su memoria también lleva el broker
    if (!falla && s.includes("const clave = `${ticker}|${nombres.join(',')}`;")) {
      s = s.replace("const clave = `${ticker}|${nombres.join(',')}`;", "const clave = `${brokerPedido()}|${ticker}|${nombres.join(',')}`;");
    }
    if (!falla && /[^.\w]enCurso\b|[^.\w]ultimoError\b/.test(s.replace(/\/\/.*$/gm, '').replace(/memorias\.set\([^)]*\)/, ''))) falla = 'quedaron usos de enCurso/ultimoError';
    if (falla) avisos.push(`${f}: es distinto a como lo esperaba (${falla}) y NO se tocó. El combo funciona, pero Recomendaciones `
      + 'puede mostrar lo calculado con el otro broker hasta que se actualice (5 min con mercado abierto). Mándame este archivo y lo ajusto.');
    else cambios.push({ archivo: f, texto: s.replace(/\n/g, n), nota: 'memoria de recomendaciones separada por broker (archivo compartido: avisa al equipo)' });
  }
}

// ---------- 6) .env.example: variables opcionales de Webull ----------
{
  const f = '.env.example';
  const t = leer(f);
  if (t !== null && !t.includes('WEBULL_SIMULADO')) {
    const n = eol(t);
    const yaTenia = t.includes('WEBULL_PERMITIR_REAL'); // ya se corrió aplicar-broker.mjs: solo falta la línea del simulado
    const bloque = yaTenia
      ? ['# Sin WEBULL_APP_KEY/SECRET el backend levanta un Webull SIMULADO en 127.0.0.1:5399 (WEBULL_SIMULADO=false lo apaga).', ''].join(n)
      : ['', '# Webull (opcional, x-broker: webull). Sin APP_KEY/APP_SECRET el backend usa un Webull SIMULADO.',
      ...(t.includes('WEBULL_APP_KEY') ? [] : ['WEBULL_APP_KEY=', 'WEBULL_APP_SECRET=', 'WEBULL_API_URL=https://api.sandbox.webull.com']),
      '# WEBULL_ACCOUNT_ID=          # vacío = la primera cuenta que regrese Webull',
      '# WEBULL_ACCESS_TOKEN=        # token 2FA ya aprobado en la app de Webull',
      '# WEBULL_PERMITIR_REAL=false  # true = deja usar una URL que NO es sandbox (dinero real). No lo actives.',
        '# Sin WEBULL_APP_KEY/SECRET el backend levanta un Webull SIMULADO en 127.0.0.1:5399 (WEBULL_SIMULADO=false lo apaga).', ''].join(n);
    cambios.push({ archivo: f, texto: t.replace(/\s*$/, '') + n + bloque, nota: 'variables de Webull de ejemplo (sin valores)' });
  }
}

// ---------- Resumen ----------
console.log(APLICAR ? '\n=== APLICANDO ===' : '\n=== REVISIÓN (no se cambió nada; agrega --aplicar para hacerlo) ===');
for (const c of cambios) {
  if (APLICAR) { if (c.borrar) fs.rmSync(ruta(c.archivo)); else fs.writeFileSync(ruta(c.archivo), c.texto, 'utf8'); }
  console.log(`${APLICAR ? '✔' : '•'} ${c.archivo}: ${c.nota}`);
}
ok.forEach((o) => console.log('= ' + o));
avisos.forEach((a) => console.log('⚠ ' + a));
if (!cambios.length) console.log('Nada que cambiar.');
console.log(APLICAR ? '\nListo. Reinicia el backend (npm run dev) y la PWA (cd pwa && npm run dev).' : '');

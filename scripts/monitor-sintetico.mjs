// Monitoreo sintético: simula un cliente real que llama a la API desplegada.
// Solo hace operaciones de LECTURA (o peticiones que se rechazan antes de escribir),
// para no llenar la base de datos con registros de prueba.
//
// Uso:  BASE_URL=https://balines-api.onrender.com node scripts/monitor-sintetico.mjs
// Sale con código 0 si todo pasa y con código 1 si algo falla (así GitHub Actions marca el run en rojo).

import { appendFileSync } from 'node:fs';

const BASE_URL = (process.env.BASE_URL || 'https://balines-api.onrender.com').replace(/\/$/, '');
const API = `${BASE_URL}/api/v1`;
const TIMEOUT_MS = 60_000;      // el plan gratuito de Render puede tardar ~1 min en despertar
const LATENCIA_MAX_MS = 5_000;  // una respuesta más lenta que esto se reporta como advertencia

// Cada chequeo: nombre, petición y validación de la respuesta.
const chequeos = [
    {
        nombre: 'Salud del servicio (GET /health)',
        ruta: '/health',
        validar: (status, cuerpo) => {
            if (status !== 200) return `esperaba 200 y recibió ${status}`;
            if (cuerpo?.data?.status !== 'ok') return `status distinto de "ok": ${cuerpo?.data?.status}`;
            if (cuerpo?.data?.servicios?.mongodb !== 'conectado') return 'MongoDB no está conectado';
            return null;
        },
    },
    {
        nombre: 'Lectura de Supabase (GET /estrategias)',
        ruta: '/estrategias',
        validar: (status, cuerpo) => {
            if (status !== 200) return `esperaba 200 y recibió ${status}`;
            if (cuerpo?.success !== true) return 'la respuesta no trae success=true';
            if (!Array.isArray(cuerpo?.data)) return 'data no es una lista';
            return null;
        },
    },
    {
        nombre: 'Lectura de MongoDB (GET /cadenas-opciones)',
        ruta: '/cadenas-opciones',
        validar: (status, cuerpo) => {
            if (status !== 200) return `esperaba 200 y recibió ${status}`;
            if (cuerpo?.success !== true) return 'la respuesta no trae success=true';
            return null;
        },
    },
    {
        // Mandamos un tipo inválido a propósito: la API debe rechazarlo con 400 sin guardar nada.
        nombre: 'Validación de entradas (POST /quant/valuar inválido)',
        ruta: '/quant/valuar',
        opciones: {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ tipo: 'INVALIDO' }),
        },
        validar: (status, cuerpo) => {
            if (status !== 400) return `esperaba 400 y recibió ${status}`;
            if (cuerpo?.success !== false) return 'el error no trae success=false';
            return null;
        },
    },
    {
        nombre: 'Ruta inexistente responde 404 en JSON',
        ruta: '/ruta-que-no-existe',
        validar: (status, cuerpo) => {
            if (status !== 404) return `esperaba 404 y recibió ${status}`;
            if (cuerpo?.success !== false) return 'el 404 no viene en formato JSON de la API';
            return null;
        },
    },
];

const ejecutar = async (chequeo) => {
    const inicio = Date.now();
    const control = new AbortController();
    const reloj = setTimeout(() => control.abort(), TIMEOUT_MS);
    try {
        const respuesta = await fetch(`${API}${chequeo.ruta}`, { ...chequeo.opciones, signal: control.signal });
        const texto = await respuesta.text();
        let cuerpo = null;
        try { cuerpo = JSON.parse(texto); } catch { /* no era JSON */ }
        const ms = Date.now() - inicio;
        const error = chequeo.validar(respuesta.status, cuerpo);
        return { nombre: chequeo.nombre, ok: !error, ms, detalle: error ?? `HTTP ${respuesta.status}` };
    } catch (e) {
        const motivo = e.name === 'AbortError' ? `sin respuesta en ${TIMEOUT_MS / 1000} s` : e.message;
        return { nombre: chequeo.nombre, ok: false, ms: Date.now() - inicio, detalle: motivo };
    } finally {
        clearTimeout(reloj);
    }
};

const main = async () => {
    console.log(`Monitoreo sintético · ${new Date().toISOString()}`);
    console.log(`Objetivo: ${API}\n`);

    // El primer chequeo "despierta" el servicio si estaba dormido; los demás ya encuentran el servicio activo.
    const resultados = [];
    for (const chequeo of chequeos) {
        const r = await ejecutar(chequeo);
        resultados.push(r);
        const marca = r.ok ? '✔' : '✘';
        const lenta = r.ok && r.ms > LATENCIA_MAX_MS ? '  (lenta)' : '';
        console.log(`${marca} ${r.nombre} · ${r.ms} ms · ${r.detalle}${lenta}`);
    }

    const fallos = resultados.filter((r) => !r.ok);
    console.log(`\nResultado: ${resultados.length - fallos.length}/${resultados.length} chequeos correctos.`);

    // Resumen visible en la pantalla del run de GitHub Actions
    if (process.env.GITHUB_STEP_SUMMARY) {
        const filas = resultados.map((r) => `| ${r.ok ? '✅' : '❌'} | ${r.nombre} | ${r.ms} ms | ${r.detalle} |`);
        const resumen = [
            `## Monitoreo sintético`,
            `Objetivo: \`${API}\``,
            '',
            '| Estado | Chequeo | Tiempo | Detalle |',
            '|---|---|---|---|',
            ...filas,
            '',
            `**${resultados.length - fallos.length}/${resultados.length} chequeos correctos.**`,
            '',
        ].join('\n');
        appendFileSync(process.env.GITHUB_STEP_SUMMARY, resumen);
    }

    process.exit(fallos.length ? 1 : 0);
};

main();

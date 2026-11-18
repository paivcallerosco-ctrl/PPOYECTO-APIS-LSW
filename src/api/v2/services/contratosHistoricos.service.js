// =====================================================================================================
// ARCHIVO: services/contratosHistoricos.service.js  →  CONTRATO REAL DE CADA SEÑAL PASADA
// QUÉ HACE: para cada señal de la bitácora (fecha, compra/venta, precio) busca el contrato que de verdad
//   existía ese día en Alpaca y su prima de cierre. compra → CALL, venta → PUT.
// POR QUÉ: así el backtest usa primas reales y no inventadas.
// =====================================================================================================
// Contrato EXACTO de cada señal de la bitácora: para una señal pasada (fecha, compra/venta, precio de la acción)
// busca en Alpaca el contrato real que existía ese día (aunque ya haya vencido) y su prima de cierre de ese día.
//   compra → CALL · venta → PUT · strike más cercano al precio · vencimiento más cercano a +30 días.
// Alpaca tiene historia de opciones desde ~feb 2024; antes de eso no hay contrato y la PWA deja el strike "≈".
import boom from '@hapi/boom';
import { obtenerContratosOpcion, obtenerBarrasOpcion } from './brokers/alpaca.adapter.js';

// NÚMEROS [Equipo] (cada uno con su razón):
//   FECHA_MINIMA 2024-02-01 = desde ahí Alpaca tiene historia de opciones.
//   MAX_SENALES 40 = límite por petición para no saturar a Alpaca.
//   CONCURRENCIA 4 = 4 búsquedas a la vez (más rápido sin pasar el límite de peticiones por minuto).
//   DIAS_VENC_MIN 14 / MAX 45 / IDEAL 30 = vencimiento entre 2 semanas y 1.5 meses, ideal 1 mes (el rango usual para operar).
//   CANDIDATOS 3 = se prueban los 3 strikes más cercanos al precio por si uno no se negoció ese día.
//   DIAS_PRIMA_TOLERANCIA 4 = se acepta una prima de hasta 4 días antes (fines de semana y feriados).
export const FECHA_MINIMA = '2024-02-01';
const MAX_SENALES = 40;
const CONCURRENCIA = 4;
const DIAS_VENC_MIN = 14;
const DIAS_VENC_MAX = 45;
const DIAS_VENC_IDEAL = 30;
const CANDIDATOS = 3;
const DIAS_PRIMA_TOLERANCIA = 4;

const cache = new Map(); // las señales pasadas no cambian: se guardan mientras el servidor esté arriba

const sumar = (f, dias) => {
    const d = new Date(`${f}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + dias);
    return d.toISOString().slice(0, 10);
};
// diasEntre = (fecha b − fecha a) en ms / 86,400,000 → días, redondeado.
const diasEntre = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

// "2024-06-14|compra|215.3,2024-07-01|venta|230" -> [{ fecha, tipo, precio }]
// leerSenales: convierte el texto "fecha|tipo|precio,..." en una lista; quita repetidas y valida cada pedazo.
export const leerSenales = (texto) => {
    const vistos = new Set();
    const salida = [];
    for (const trozo of String(texto || '').split(',')) {
        const [fecha, tipo, precioTxt] = trozo.trim().split('|');
        const precio = Number(precioTxt);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha || '') || !['compra', 'venta'].includes(tipo) || !(precio > 0)) {
            throw boom.badRequest(`Señal inválida "${trozo}". Formato: fecha|compra|precio o fecha|venta|precio.`);
        }
        const clave = `${fecha}|${tipo}|${precio.toFixed(2)}`;
        if (vistos.has(clave)) continue;
        vistos.add(clave);
        salida.push({ fecha, tipo, precio: Number(precio.toFixed(2)) });
    }
    if (!salida.length) throw boom.badRequest('senales es obligatorio.');
    if (salida.length > MAX_SENALES) throw boom.badRequest(`Máximo ${MAX_SENALES} señales por petición.`);
    return salida;
};

const resolverSenal = async (ticker, { fecha, tipo, precio }) => {
    if (fecha < FECHA_MINIMA) return { fecha, tipo, precio, exacto: false, motivo: `Alpaca tiene opciones desde ${FECHA_MINIMA}` };
    const tipoOpcion = tipo === 'compra' ? 'call' : 'put';
    const filtros = {
        tipo: tipoOpcion,
        vencimiento_desde: sumar(fecha, DIAS_VENC_MIN),
        vencimiento_hasta: sumar(fecha, DIAS_VENC_MAX),
        // Rango de strikes = precio ± 8 % [Equipo] (× 0.92 y × 1.08): suficiente para encontrar el más cercano sin bajar cientos.
        strike_gte: Math.floor(precio * 0.92),
        strike_lte: Math.ceil(precio * 1.08),
    };
    // Vencidos (inactive) y todavía vigentes (active): según la fecha de la señal, el contrato puede estar en cualquiera.
    const [vencidos, vigentes] = await Promise.all([
        obtenerContratosOpcion(ticker, { ...filtros, estado: 'inactive' }),
        obtenerContratosOpcion(ticker, { ...filtros, estado: 'active' }),
    ]);
    const porSimbolo = new Map();
    for (const c of [...vencidos, ...vigentes]) porSimbolo.set(c.symbol, c);
    const todos = [...porSimbolo.values()].filter((c) => Number(c.strike_price) > 0);
    if (!todos.length) return { fecha, tipo, precio, exacto: false, motivo: 'Sin contratos de ese día en Alpaca' };

    // Vencimiento más cercano a +30 días y, dentro de él, los strikes más cercanos al precio
    // Escoge el vencimiento cuya distancia a 30 días sea la menor: |días − 30| más pequeño.
    const venc = [...new Set(todos.map((c) => c.expiration_date))]
        .sort((x, y) => Math.abs(diasEntre(fecha, x) - DIAS_VENC_IDEAL) - Math.abs(diasEntre(fecha, y) - DIAS_VENC_IDEAL))[0];
    const candidatos = todos.filter((c) => c.expiration_date === venc)
        .sort((x, y) => Math.abs(Number(x.strike_price) - precio) - Math.abs(Number(y.strike_price) - precio))
        .slice(0, CANDIDATOS);

    // Para cada candidato pide las velas de la opción de 6 días antes a 1 después y toma la última hasta la fecha de la señal.
    for (const c of candidatos) {
        const barras = await obtenerBarrasOpcion(c.symbol, { desde: sumar(fecha, -6), hasta: sumar(fecha, 1) });
        const previas = barras.filter((b) => String(b.t).slice(0, 10) <= fecha);
        const b = previas[previas.length - 1];
        if (b && diasEntre(String(b.t).slice(0, 10), fecha) <= DIAS_PRIMA_TOLERANCIA) {
            return {
                fecha, tipo, precio, exacto: true, simbolo: c.symbol, tipo_opcion: tipoOpcion,
                strike: Number(c.strike_price), vencimiento: c.expiration_date,
                prima: Number(b.c), fecha_prima: String(b.t).slice(0, 10), volumen: b.v ?? null,
            };
        }
    }
    // Hubo contrato pero no operó ese día (sin prima): se muestra el contrato sin precio
    const c = candidatos[0];
    return {
        fecha, tipo, precio, exacto: true, simbolo: c.symbol, tipo_opcion: tipoOpcion,
        strike: Number(c.strike_price), vencimiento: c.expiration_date, prima: null, fecha_prima: null, volumen: null,
    };
};

// obtenerContratosHistoricos: reparte las señales entre 4 "trabajadores" que van tomando la siguiente libre.
//   Lo ya resuelto se guarda en cache (las señales pasadas no cambian).
export const obtenerContratosHistoricos = async ({ ticker, senales }) => {
    const t = String(ticker || '').toUpperCase().trim();
    if (!/^[A-Z.\-]{1,10}$/.test(t)) throw boom.badRequest('ticker inválido.');
    const lista = leerSenales(senales);
    const resultados = new Array(lista.length);
    let siguiente = 0;
    let primerError = null;

    const trabajador = async () => {
        while (siguiente < lista.length) {
            const i = siguiente++;
            const s = lista[i];
            const clave = `${t}|${s.fecha}|${s.tipo}|${s.precio}`;
            if (cache.has(clave)) { resultados[i] = cache.get(clave); continue; }
            try {
                resultados[i] = await resolverSenal(t, s);
                cache.set(clave, resultados[i]);
            } catch (error) {
                primerError = primerError || error;
                resultados[i] = { ...s, exacto: false, motivo: error.message };
            }
        }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCIA, lista.length) }, trabajador));
    // Si TODAS fallaron (llaves, Alpaca caído) se avisa con el error real; si fue parcial, cada una trae su motivo
    if (primerError && resultados.every((r) => r.motivo && !r.exacto && r.motivo === primerError.message)) throw primerError;
    return { ticker: t, desde: FECHA_MINIMA, total: resultados.length, contratos: resultados };
};

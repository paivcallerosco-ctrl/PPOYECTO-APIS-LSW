// =====================================================================================================
// ARCHIVO: services/multipierna.service.js  →  MÉTRICAS Y MATRIZ DE POSICIONES CON VARIAS PIERNAS
// QUÉ HACE: lee las piernas (de la URL o del JSON), se las pasa al motor quant/multipierna.js y da formato a la respuesta.
// POR QUÉ: las cuentas viven en quant/; aquí solo se traduce la entrada y se redondea la salida.
// =====================================================================================================
import boom from '@hapi/boom';
import {
    analizarPosicion,
    matrizPL,
} from '../quant/multipierna.js';

// ---------- Utilidades compartidas (las usa también ratioSpread.service.js) ----------

// Redondeo que respeta null (ganancia/pérdida ilimitada) y valores no numéricos
// redondear: a d decimales (4 por defecto). Si es null (ganancia o pérdida ILIMITADA) lo deja como null.
export const redondear = (n, d = 4) => (typeof n === 'number' && Number.isFinite(n) ? Number(n.toFixed(d)) : n);

// Los RangeError del motor se convierten en 400; cualquier otro error se relanza
// conMotor: el motor lanza RangeError cuando un dato está fuera de rango (ej. strike negativo) → se convierte en 400.
export const conMotor = (fn) => {
    try {
        return fn();
    } catch (error) {
        if (error instanceof RangeError) throw boom.badRequest(error.message);
        throw error;
    }
};

const redondearGriegas = (g, d = 6) => Object.fromEntries(Object.entries(g).map(([k, v]) => [k, redondear(v, d)]));

// Piernas valuadas del motor → formato de respuesta
export const formatearPiernas = (piernas) =>
    piernas.map((p) => ({
        accion: p.accion,
        tipo: p.tipo,
        strike: p.strike,
        cantidad: p.cantidad,
        fecha_vencimiento: p.fecha_vencimiento,
        T: redondear(p.T, 6),
        volatilidad: redondear(p.volatilidad, 6),
        prima: redondear(p.prima),
        prima_origen: p.prima_origen,
        prima_modelo: redondear(p.prima_modelo),
        griegas: redondearGriegas(p.griegas),
    }));

// Resultado de analizarPosicion → bloque `analisis` (el mismo en /analizar y en /metrics)
// por_contrato: lo mismo pero × 100 (un contrato = 100 acciones), redondeado a centavos.
export const formatearAnalisis = (a) => ({
    credito_neto: redondear(a.credito_neto),
    breakevens: a.breakevens.map((b) => redondear(b)),
    max_ganancia: redondear(a.max_ganancia),
    precio_max_ganancia: redondear(a.precio_max_ganancia),
    max_perdida: redondear(a.max_perdida),
    precio_max_perdida: redondear(a.precio_max_perdida),
    ganancia_ilimitada: a.ganancia_ilimitada,
    perdida_ilimitada: a.perdida_ilimitada,
    pendiente_final: a.pendiente_final,
    griegas_netas: redondearGriegas(a.griegas_netas),
    por_contrato: {
        credito_neto: redondear(a.por_contrato.credito_neto, 2),
        max_ganancia: redondear(a.por_contrato.max_ganancia, 2),
        max_perdida: redondear(a.por_contrato.max_perdida, 2),
        griegas_netas: redondearGriegas(a.por_contrato.griegas_netas, 4),
    },
});

// ---------- Lectura de la entrada (query o body) ----------

// CAMPOS_MERCADO: lo que describe el mercado: S (precio_subyacente), T o fecha de vencimiento, r, σ y dividendos.
const CAMPOS_MERCADO = [
    'precio_subyacente', 'T', 'fecha_vencimiento', 'fecha_referencia',
    'tasa_libre_riesgo', 'volatilidad', 'dividendos',
];

// "ACCION:TIPO:STRIKE:CANTIDAD[:PRIMA[:VENCIMIENTO]]", ej. "VENTA:CALL:100:1" o "COMPRA:CALL:80:1::2027-01-15".
// VENCIMIENTO puede ser una fecha (AAAA-MM-DD) o T en años (ej. 0.25).
// parsearPierna: "VENTA:CALL:100:1" → { accion: VENTA, tipo: CALL, strike: 100, cantidad: 1 }.
//   Si el 6.º pedazo es número (0.25) es T en años; si no, es una fecha de vencimiento.
const parsearPierna = (texto, i) => {
    const partes = String(texto).trim().split(':').map((s) => s.trim());
    if (partes.length < 4 || partes.length > 6) {
        throw boom.badRequest(
            `piernas[${i}]: el formato es ACCION:TIPO:STRIKE:CANTIDAD[:PRIMA[:VENCIMIENTO]] (ej. VENTA:CALL:100:1); se recibió "${texto}".`
        );
    }
    const [accion, tipo, strike, cantidad, prima, vencimiento] = partes;
    const pierna = { accion, tipo, strike, cantidad };
    if (prima !== undefined && prima !== '') pierna.prima = prima;
    if (vencimiento) {
        if (/^\d*\.?\d+$/.test(vencimiento)) pierna.T = vencimiento;
        else pierna.fecha_vencimiento = vencimiento;
    }
    return pierna;
};

// piernas por query: "VENTA:CALL:100:1,COMPRA:CALL:110:2", repetido (?piernas=..&piernas=..) o un JSON "[{...}]"
// parsearPiernasQuery: acepta "a,b", el parámetro repetido (?piernas=a&piernas=b) o un JSON "[{...}]".
const parsearPiernasQuery = (valor) => {
    if (valor === undefined || valor === '') {
        throw boom.badRequest('Falta el parámetro piernas (ej. piernas=VENTA:CALL:100:1,COMPRA:CALL:110:2).');
    }
    const lista = Array.isArray(valor) ? valor : [valor];
    const piernas = [];
    for (const v of lista) {
        const texto = String(v).trim();
        if (texto.startsWith('[')) {
            let arreglo;
            try {
                arreglo = JSON.parse(texto);
            } catch {
                throw boom.badRequest('piernas no es un JSON válido.');
            }
            if (!Array.isArray(arreglo)) throw boom.badRequest('piernas debe ser un arreglo.');
            piernas.push(...arreglo);
        } else {
            texto.split(',').filter((t) => t.trim() !== '').forEach((t) => piernas.push(parsearPierna(t, piernas.length)));
        }
    }
    return piernas;
};

const numeroOpcional = (v, nombre) => {
    if (v === undefined || v === '') return undefined;
    if (Array.isArray(v)) throw boom.badRequest(`${nombre} no puede repetirse.`);
    return Number(v);
};

// Opciones de /payoff-matrix (en query llegan como texto)
const leerOpcionesMatriz = (origen = {}) => {
    const opciones = {};
    if (origen.eje !== undefined && origen.eje !== '') opciones.eje = String(origen.eje);
    for (const campo of ['desde', 'hasta', 'puntos', 'columnas']) {
        const n = numeroOpcional(origen[campo], campo);
        if (n !== undefined) opciones[campo] = n;
    }
    if (origen.cambios !== undefined && origen.cambios !== '') {
        const bruto = Array.isArray(origen.cambios) ? origen.cambios : String(origen.cambios).split(',');
        opciones.cambios = bruto.map((c) => Number(c));
    }
    return opciones;
};

// GET: todo viene en la query (mercado "plano")
export const entradaDesdeQuery = (query = {}) => {
    const mercado = {};
    for (const campo of CAMPOS_MERCADO) {
        if (query[campo] === undefined || query[campo] === '') continue;
        if (Array.isArray(query[campo])) throw boom.badRequest(`${campo} no puede repetirse.`);
        mercado[campo] = query[campo];
    }
    return { piernas: parsearPiernasQuery(query.piernas), mercado, opciones: leerOpcionesMatriz(query) };
};

// POST equivalente: { piernas: [...], mercado: {...}, eje, desde, hasta, puntos, columnas, cambios }
export const entradaDesdeBody = (body) => {
    if (body === null || typeof body !== 'object' || Array.isArray(body)) {
        throw boom.badRequest('El cuerpo debe ser un objeto JSON con piernas y mercado.');
    }
    if (!Array.isArray(body.piernas)) throw boom.badRequest('piernas debe ser un arreglo.');
    if (body.mercado === null || typeof body.mercado !== 'object' || Array.isArray(body.mercado)) {
        throw boom.badRequest('mercado debe ser un objeto.');
    }
    return { piernas: body.piernas, mercado: body.mercado, opciones: leerOpcionesMatriz(body) };
};

// ---------- Servicios ----------

// [G] /metrics: breakevens, ganancia y pérdida máximas, delta neta (mismos números que /analizar)
// calcularMetricas: breakevens, ganancia y pérdida máximas y griegas netas (mismos números que /analizar).
export const calcularMetricas = ({ piernas, mercado }) =>
    conMotor(() => {
        const a = analizarPosicion(piernas, mercado);
        return {
            ...formatearAnalisis(a),
            delta_neta: redondear(a.griegas_netas.delta, 6),
            vencimiento_referencia: {
                T: redondear(a.vencimiento_referencia.T, 6),
                vencimientos_distintos: a.vencimiento_referencia.vencimientos_distintos,
            },
            piernas: formatearPiernas(a.piernas),
            avisos: a.avisos,
        };
    });

// [G] /payoff-matrix: matriz de P/L por acción (precios × días o precios × volatilidad)
// calcularMatrizPayoff: tabla de P/L por acción. Filas = precios del subyacente; columnas = días o cambios de volatilidad.
export const calcularMatrizPayoff = ({ piernas, mercado, opciones }) =>
    conMotor(() => {
        const mx = matrizPL(piernas, mercado, opciones);
        return {
            eje: mx.eje,
            unidad: 'P/L por acción (multiplica por 100 para un contrato)',
            T_referencia: redondear(mx.T_referencia, 6),
            precios: mx.precios.map((p) => redondear(p, 2)),
            columnas: mx.columnas.map((c) =>
                c.dias !== undefined
                    ? { dias: redondear(c.dias, 2) }
                    : { cambio_volatilidad: c.cambio_volatilidad }
            ),
            valores: mx.valores.map((fila) => fila.map((v) => redondear(v))), // valores[i][j]: precio i, columna j
        };
    });

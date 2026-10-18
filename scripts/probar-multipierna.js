// Pruebas del motor multi-pierna (Fase 1). Se ejecuta con: npm run test:motor
// Imprime ✔/✘ por prueba y termina con código 1 si alguna falla (para no hacer commit en rojo).
import {
    validarPiernas,
    valuarPiernas,
    pagoVencimiento,
    pagoHoy,
    analizarPosicion,
    curvaPL,
    escenarios,
    matrizPL,
    construirPiernasRatio,
} from '../src/api/v1/quant/multipierna.js';
import { precioBS } from '../src/api/v1/quant/valuar.js';

// ---------- Mini marco de pruebas ----------
let aprobadas = 0;
const fallas = [];

const probar = (nombre, fn) => {
    try {
        fn();
        aprobadas++;
        console.log(`  ✔ ${nombre}`);
    } catch (error) {
        fallas.push(nombre);
        console.log(`  ✘ ${nombre}\n      → ${error.message}`);
    }
};

const afirmar = (condicion, mensaje) => {
    if (!condicion) throw new Error(mensaje);
};

const cerca = (real, esperado, tol, etiqueta) => {
    if (typeof real !== 'number' || !Number.isFinite(real) || Math.abs(real - esperado) > tol) {
        throw new Error(`${etiqueta}: se obtuvo ${real}, se esperaba ${esperado} (±${tol})`);
    }
};

const lanza = (fn, fragmento, etiqueta) => {
    try {
        fn();
    } catch (error) {
        if (!(error instanceof RangeError)) throw new Error(`${etiqueta}: se esperaba RangeError y llegó ${error.name}`);
        if (fragmento && !error.message.includes(fragmento)) {
            throw new Error(`${etiqueta}: el mensaje "${error.message}" no contiene "${fragmento}"`);
        }
        return;
    }
    throw new Error(`${etiqueta}: se esperaba un RangeError y no se lanzó nada`);
};

// ---------- Datos de referencia (CLAUDE.md: S=100, T=0.25, r=0.05, σ=0.30) ----------
const mercado = { precio_subyacente: 100, T: 0.25, tasa_libre_riesgo: 0.05, volatilidad: 0.30 };
const TOL = 0.01; // dólares (crédito, breakevens, ganancia y pérdida máximas)
const TOL_G = 0.001; // griegas (se publican con 3 decimales)

const casos = [
    {
        nombre: 'Call backspread V1C100 C2C110',
        piernas: construirPiernasRatio({ variante: 'BACKSPREAD', tipo: 'CALL', k1: 100, k2: 110 }),
        credito: 0.89, breakevens: [100.89, 119.11],
        gananciaIlimitada: true, maxGanancia: null,
        perdidaIlimitada: false, maxPerdida: -9.11, precioMaxPerdida: 110,
        delta: 0.070, gamma: 0.0212, vega: 0.159, theta: -0.027,
    },
    {
        nombre: 'Call ratio C1C100 V2C110',
        piernas: construirPiernasRatio({ variante: 'RATIO', tipo: 'CALL', k1: 100, k2: 110 }),
        credito: -0.89, breakevens: [100.89, 119.11],
        gananciaIlimitada: false, maxGanancia: 9.11, precioMaxGanancia: 110,
        perdidaIlimitada: true, maxPerdida: null,
        delta: -0.070, gamma: -0.0212, vega: -0.159, theta: 0.027,
    },
    {
        nombre: 'Put backspread V1P100 C2P90',
        piernas: construirPiernasRatio({ variante: 'BACKSPREAD', tipo: 'PUT', k1: 100, k2: 90 }),
        credito: 1.86, breakevens: [81.86, 98.14],
        gananciaIlimitada: false, maxGanancia: 81.86, precioMaxGanancia: 0,
        perdidaIlimitada: false, maxPerdida: -8.14, precioMaxPerdida: 90,
        delta: 0.048, gamma: 0.0105, vega: 0.078, theta: -0.014,
    },
];

// ---------- 1.4 Casos de referencia ----------
console.log('\nCasos de referencia (tolerancia 0.01)');
for (const c of casos) {
    probar(c.nombre, () => {
        const a = analizarPosicion(c.piernas, mercado);
        cerca(a.credito_neto, c.credito, TOL, 'crédito neto');
        afirmar(a.breakevens.length === c.breakevens.length, `breakevens: se obtuvieron ${a.breakevens.length} (${a.breakevens.map((x) => x.toFixed(2))}), se esperaban ${c.breakevens.length}`);
        c.breakevens.forEach((b, i) => cerca(a.breakevens[i], b, TOL, `breakeven ${i + 1}`));

        afirmar(a.ganancia_ilimitada === c.gananciaIlimitada, `ganancia_ilimitada debía ser ${c.gananciaIlimitada}`);
        afirmar(a.perdida_ilimitada === c.perdidaIlimitada, `perdida_ilimitada debía ser ${c.perdidaIlimitada}`);
        if (c.maxGanancia === null) afirmar(a.max_ganancia === null, 'max_ganancia debía ser null (ilimitada)');
        else {
            cerca(a.max_ganancia, c.maxGanancia, TOL, 'ganancia máxima');
            cerca(a.precio_max_ganancia, c.precioMaxGanancia, TOL, 'precio de la ganancia máxima');
        }
        if (c.maxPerdida === null) afirmar(a.max_perdida === null, 'max_perdida debía ser null (ilimitada)');
        else {
            cerca(a.max_perdida, c.maxPerdida, TOL, 'pérdida máxima');
            cerca(a.precio_max_perdida, c.precioMaxPerdida, TOL, 'precio de la pérdida máxima');
        }

        cerca(a.griegas_netas.delta, c.delta, TOL_G, 'delta neta');
        cerca(a.griegas_netas.gamma, c.gamma, TOL_G, 'gamma neta');
        cerca(a.griegas_netas.vega, c.vega, TOL_G, 'vega neta');
        cerca(a.griegas_netas.theta, c.theta, TOL_G, 'theta neta');
    });
}

probar('Totales por contrato = ×100 (call backspread)', () => {
    const a = analizarPosicion(casos[0].piernas, mercado);
    cerca(a.por_contrato.credito_neto, a.credito_neto * 100, 1e-9, 'crédito por contrato');
    cerca(a.por_contrato.max_perdida, a.max_perdida * 100, 1e-9, 'pérdida por contrato');
    cerca(a.por_contrato.max_perdida, -910.57, 0.5, 'pérdida por contrato vs plan (−910.57)');
    afirmar(a.por_contrato.max_ganancia === null, 'ganancia por contrato debía ser null');
});

// ---------- Pruebas extra ----------
console.log('\nPruebas extra');

probar('Paridad put-call: C − P = S·e^(−qT) − K·e^(−rT)', () => {
    for (const q of [0, 0.03]) {
        const m = { ...mercado, dividendos: q };
        const [call, put] = valuarPiernas(
            [
                { accion: 'COMPRA', tipo: 'CALL', strike: 105 },
                { accion: 'COMPRA', tipo: 'PUT', strike: 105 },
            ].map((p) => ({ ...p, cantidad: 1 })),
            m
        );
        const esperado = 100 * Math.exp(-q * 0.25) - 105 * Math.exp(-0.05 * 0.25);
        cerca(call.prima - put.prima, esperado, 1e-6, `C − P con q = ${q}`);
    }
});

probar('Ratio 2:3: el P/L en cada breakeven es 0 y el crédito coincide con Black-Scholes', () => {
    const piernas = construirPiernasRatio({ variante: 'BACKSPREAD', tipo: 'CALL', k1: 100, k2: 110, ratio: { corto: 2, largo: 3 } });
    const a = analizarPosicion(piernas, mercado);
    const cEsperado = -2 * precioBS('CALL', 100, 100, 0.25, 0.05, 0.3) + 3 * precioBS('CALL', 100, 110, 0.25, 0.05, 0.3);
    cerca(a.credito_neto, -cEsperado, 1e-9, 'crédito neto');
    afirmar(a.breakevens.length > 0, 'debía haber al menos un breakeven');
    for (const b of a.breakevens) cerca(pagoVencimiento(piernas, mercado, b), 0, 1e-6, `P/L en el breakeven ${b.toFixed(4)}`);
    afirmar(a.ganancia_ilimitada && a.pendiente_final === 1, 'pendiente final debía ser +1 (−2 + 3)');
});

probar('Strikes iguales dan error', () => {
    lanza(() => construirPiernasRatio({ variante: 'BACKSPREAD', tipo: 'CALL', k1: 100, k2: 100 }), 'iguales', 'calls con k1 = k2');
    lanza(() => construirPiernasRatio({ variante: 'RATIO', tipo: 'PUT', k1: 90, k2: 90 }), 'iguales', 'puts con k1 = k2');
});

probar('Orden de strikes y ratio inválidos dan error', () => {
    lanza(() => construirPiernasRatio({ variante: 'RATIO', tipo: 'CALL', k1: 110, k2: 100 }), 'k1 < k2', 'call con k1 > k2');
    lanza(() => construirPiernasRatio({ variante: 'RATIO', tipo: 'PUT', k1: 90, k2: 100 }), 'k1 > k2', 'put con k1 < k2');
    lanza(() => construirPiernasRatio({ variante: 'RATIO', tipo: 'CALL', k1: 100, k2: 110, ratio: { corto: 2, largo: 2 } }), 'distintos', 'ratio 2:2');
    lanza(() => construirPiernasRatio({ variante: 'RATIO', tipo: 'CALL', k1: 100, k2: 110, ratio: { corto: 1, largo: 1.5 } }), 'enteros', 'ratio 1:1.5');
    lanza(() => construirPiernasRatio({ variante: 'OTRA', tipo: 'CALL', k1: 100, k2: 110 }), 'variante', 'variante inválida');
});

probar('Volatilidad muy baja (σ = 0.01): sin NaN y con ceros coherentes', () => {
    const m = { ...mercado, volatilidad: 0.01 };
    const a = analizarPosicion(casos[0].piernas, m);
    const numeros = [a.credito_neto, a.max_perdida, ...Object.values(a.griegas_netas), ...a.breakevens];
    afirmar(numeros.every(Number.isFinite), 'apareció NaN o Infinity');
    afirmar(a.max_perdida <= 0, 'la pérdida máxima debía ser ≤ 0');
    const e = escenarios(casos[0].piernas, m);
    afirmar(e.volatilidad.every((x) => Number.isFinite(x.pl_hoy)), 'escenarios de volatilidad con valores no finitos (piso 0.01)');
});

probar('Validaciones de entrada lanzan RangeError con mensaje claro', () => {
    const ok = { accion: 'COMPRA', tipo: 'CALL', strike: 100, cantidad: 1 };
    lanza(() => validarPiernas([]), 'al menos una pierna', 'arreglo vacío');
    lanza(() => validarPiernas('x'), 'arreglo', 'no es arreglo');
    lanza(() => validarPiernas([{ ...ok, accion: 'MANTENER' }]), 'accion', 'acción inválida');
    lanza(() => validarPiernas([{ ...ok, tipo: 'FUTURO' }]), 'tipo', 'tipo inválido');
    lanza(() => validarPiernas([{ ...ok, strike: 0 }]), 'strike', 'strike 0');
    lanza(() => validarPiernas([{ ...ok, strike: -5 }]), 'strike', 'strike negativo');
    lanza(() => validarPiernas([{ ...ok, cantidad: 1.5 }]), 'cantidad', 'cantidad decimal');
    lanza(() => validarPiernas([{ ...ok, cantidad: 0 }]), 'cantidad', 'cantidad 0');
    lanza(() => validarPiernas([{ ...ok, prima: -1 }]), 'prima', 'prima negativa');
    lanza(() => analizarPosicion([ok], { ...mercado, precio_subyacente: 0 }), 'precio_subyacente', 'S = 0');
    lanza(() => analizarPosicion([ok], { ...mercado, volatilidad: 0 }), 'volatilidad', 'volatilidad 0');
    lanza(() => analizarPosicion([ok], { precio_subyacente: 100, tasa_libre_riesgo: 0.05, volatilidad: 0.3 }), 'vencimiento', 'sin T ni fecha');
    lanza(() => analizarPosicion([{ ...ok, fecha_vencimiento: '2020-01-01' }], { ...mercado, T: undefined }), 'futuro', 'fecha pasada');
    lanza(() => analizarPosicion([{ ...ok, fecha_vencimiento: 'no-es-fecha' }], { ...mercado, T: undefined }), 'fecha', 'fecha inválida');
    lanza(() => pagoVencimiento([ok], mercado, -1), 'precioFinal', 'precio final negativo');
});

probar('Primas de mercado reemplazan a las del modelo', () => {
    const piernas = construirPiernasRatio({ variante: 'BACKSPREAD', tipo: 'CALL', k1: 100, k2: 110 });
    piernas[0].prima = 6.6;
    piernas[1].prima = 2.8;
    const a = analizarPosicion(piernas, mercado);
    cerca(a.credito_neto, 6.6 - 2 * 2.8, 1e-9, 'crédito con primas de mercado');
    afirmar(a.piernas.every((p) => p.prima_origen === 'MERCADO'), 'prima_origen debía ser MERCADO');
    afirmar(!a.avisos.some((x) => x.includes('Black-Scholes')), 'no debía avisar de primas del modelo');
});

probar('Aviso de primas del modelo cuando no vienen primas', () => {
    const a = analizarPosicion(casos[0].piernas, mercado);
    afirmar(a.piernas.every((p) => p.prima_origen === 'MODELO'), 'prima_origen debía ser MODELO');
    afirmar(a.avisos.some((x) => x.includes('Black-Scholes')), 'faltó el aviso de primas del modelo');
});

probar('Mismo vencimiento por fecha_vencimiento: T = días / 365', () => {
    const piernas = construirPiernasRatio({ variante: 'BACKSPREAD', tipo: 'CALL', k1: 100, k2: 110, fecha_vencimiento: '2026-04-02' });
    const v = valuarPiernas(piernas, { ...mercado, T: undefined, fecha_referencia: '2026-01-01' });
    cerca(v[0].T, 91 / 365, 1e-9, 'T calculada');
    afirmar(v[0].T === v[1].T, 'ambas patas debían tener el mismo T');
});

// ---------- 1.2 Vencimientos distintos ----------
console.log('\nVencimientos distintos (PMCC)');

const pmcc = [
    { accion: 'COMPRA', tipo: 'CALL', strike: 80, cantidad: 1, T: 1.0 }, // LEAPS
    { accion: 'VENTA', tipo: 'CALL', strike: 110, cantidad: 1, T: 0.25 }, // corta
];

probar('P/L al vencimiento más cercano: la corta vale su intrínseco y la LEAPS se valúa con el tiempo restante', () => {
    const { r, volatilidad: s } = { r: 0.05, volatilidad: 0.3 };
    const [largo, corto] = valuarPiernas(pmcc, mercado);
    for (const S of [90, 110, 125]) {
        const esperado =
            (precioBS('CALL', S, 80, 0.75, r, s) - largo.prima) - (Math.max(S - 110, 0) - corto.prima);
        cerca(pagoVencimiento(pmcc, mercado, S), esperado, 1e-9, `P/L en S = ${S}`);
    }
});

probar('P/L de hoy en el precio actual es 0 cuando las primas vienen del modelo', () => {
    cerca(pagoHoy(pmcc, mercado, 100), 0, 1e-9, 'P/L de hoy');
});

probar('Pendiente final 0 (sin ilimitados), aviso de vencimientos distintos y breakevens con P/L ≈ 0', () => {
    const a = analizarPosicion(pmcc, mercado);
    afirmar(a.pendiente_final === 0, 'pendiente_final debía ser 0');
    afirmar(!a.ganancia_ilimitada && !a.perdida_ilimitada, 'no debía haber ilimitados');
    afirmar(a.vencimiento_referencia.vencimientos_distintos, 'vencimientos_distintos debía ser true');
    afirmar(a.avisos.some((x) => x.includes('vencimientos distintos')), 'faltó el aviso de vencimientos distintos');
    afirmar(Number.isFinite(a.max_ganancia) && Number.isFinite(a.max_perdida), 'máximos debían ser finitos');
    for (const b of a.breakevens) cerca(pagoVencimiento(pmcc, mercado, b), 0, 1e-6, `P/L en el breakeven ${b.toFixed(4)}`);
});

probar('Vencimientos distintos por fecha: la pata más cercana manda', () => {
    const piernas = [
        { accion: 'COMPRA', tipo: 'CALL', strike: 80, cantidad: 1, fecha_vencimiento: '2027-01-01' },
        { accion: 'VENTA', tipo: 'CALL', strike: 110, cantidad: 1, fecha_vencimiento: '2026-04-01' },
    ];
    const a = analizarPosicion(piernas, { precio_subyacente: 100, tasa_libre_riesgo: 0.05, volatilidad: 0.3, fecha_referencia: '2026-01-01' });
    cerca(a.vencimiento_referencia.T, 90 / 365, 1e-9, 'T de referencia');
});

// ---------- Curva y escenarios ----------
console.log('\nCurva y escenarios');

probar('curvaPL: 41 puntos de 60 a 140 y P/L de hoy = 0 en S = 100 (primas del modelo)', () => {
    const c = curvaPL(casos[0].piernas, mercado);
    afirmar(c.length === 41, `se esperaban 41 puntos y hay ${c.length}`);
    cerca(c[0].precio, 60, 1e-9, 'primer precio');
    cerca(c[c.length - 1].precio, 140, 1e-9, 'último precio');
    const medio = c[20];
    cerca(medio.precio, 100, 1e-9, 'precio central');
    cerca(medio.pl_hoy, 0, 1e-9, 'P/L de hoy en S = 100');
    cerca(medio.pl_vencimiento, pagoVencimiento(casos[0].piernas, mercado, 100), 1e-9, 'P/L al vencimiento en S = 100');
    lanza(() => curvaPL(casos[0].piernas, mercado, { puntos: 1 }), 'puntos', 'puntos inválidos');
});

probar('escenarios: 5 de precio y 2 de volatilidad; el backspread (vega > 0) gana con más volatilidad', () => {
    const e = escenarios(casos[0].piernas, mercado);
    afirmar(e.precio.length === 5 && e.volatilidad.length === 2, 'cantidad de escenarios incorrecta');
    cerca(e.precio[2].pl_hoy, 0, 1e-9, 'escenario 0% (hoy)');
    afirmar(e.volatilidad[0].cambio_volatilidad === 0.20 && e.volatilidad[0].pl_hoy > 0, 'con +20 puntos de volatilidad debía ganar');
    afirmar(e.volatilidad[1].cambio_volatilidad === -0.10 && e.volatilidad[1].pl_hoy < 0, 'con −10 puntos de volatilidad debía perder');
});

probar('matrizPL (eje DIAS): primera columna = P/L de hoy, última = P/L al vencimiento', () => {
    const mx = matrizPL(casos[0].piernas, mercado, { puntos: 41, columnas: 5 });
    afirmar(mx.eje === 'DIAS' && mx.precios.length === 41 && mx.valores.length === 41, 'dimensiones de filas incorrectas');
    afirmar(mx.columnas.length === 5 && mx.valores.every((f) => f.length === 5), 'dimensiones de columnas incorrectas');
    cerca(mx.columnas[0].dias, 0, 1e-9, 'primera columna (días)');
    cerca(mx.columnas[4].dias, 0.25 * 365, 1e-6, 'última columna (días)');
    const c = curvaPL(casos[0].piernas, mercado);
    mx.precios.forEach((precio, i) => {
        cerca(mx.valores[i][0], c[i].pl_hoy, 1e-9, `hoy en S = ${precio.toFixed(2)}`);
        cerca(mx.valores[i][4], c[i].pl_vencimiento, 1e-9, `vencimiento en S = ${precio.toFixed(2)}`);
    });
});

probar('matrizPL (eje VOLATILIDAD): la columna de cambio 0 coincide con el P/L de hoy', () => {
    const mx = matrizPL(casos[0].piernas, mercado, { eje: 'VOLATILIDAD', puntos: 41, cambios: [-0.1, 0, 0.2] });
    afirmar(mx.valores.every((f) => f.length === 3), 'dimensiones de columnas incorrectas');
    const c = curvaPL(casos[0].piernas, mercado);
    mx.precios.forEach((precio, i) => cerca(mx.valores[i][1], c[i].pl_hoy, 1e-9, `S = ${precio.toFixed(2)}`));
    afirmar(mx.valores[20][2] > mx.valores[20][0], 'con más volatilidad el backspread debía valer más');
});

probar('matrizPL con parámetros inválidos lanza RangeError', () => {
    lanza(() => matrizPL(casos[0].piernas, mercado, { eje: 'OTRO' }), 'eje', 'eje inválido');
    lanza(() => matrizPL(casos[0].piernas, mercado, { puntos: 1 }), 'puntos', 'puntos inválidos');
    lanza(() => matrizPL(casos[0].piernas, mercado, { columnas: 1 }), 'columnas', 'columnas inválidas');
    lanza(() => matrizPL(casos[0].piernas, mercado, { eje: 'VOLATILIDAD', cambios: [] }), 'cambios', 'cambios vacíos');
    lanza(() => matrizPL(casos[0].piernas, mercado, { desde: 1.5, hasta: 1.2 }), 'desde', 'rango inválido');
});

// ---------- Resumen ----------
const total = aprobadas + fallas.length;
console.log(`\n${aprobadas}/${total} pruebas pasaron.`);
if (fallas.length) {
    console.log(`Fallaron: ${fallas.join(' | ')}`);
    process.exit(1);
}
console.log('Motor multi-pierna correcto.');
// Motor multi-pierna (Fase 1): matemáticas puras, sin Express, sin base de datos y sin boom.
// Los errores de entrada se lanzan como RangeError; los services los convierten en boom.badRequest.
//
// Convenciones (ver CLAUDE.md):
// - Pierna: { accion: 'COMPRA'|'VENTA', tipo: 'CALL'|'PUT', strike, cantidad, prima, fecha_vencimiento }
//   signo +1 compra, -1 venta. `prima` es opcional: si no viene se calcula con Black-Scholes (F0).
//   Opcionales por pierna: `iv` (volatilidad propia) y `T` (años a vencimiento).
// - Todos los precios y P/L son POR ACCIÓN; los totales por contrato (×100) van en `por_contrato`.
// - T en años; r, q y volatilidad en decimal; theta por día; vega y rho por 1%.
// - P/L al vencimiento = Σ signo · cantidad · (valor de la pata − prima).
// - Con vencimientos distintos, "al vencimiento" es el vencimiento más cercano: las patas que vencen
//   ese día valen su intrínseco y las demás se valúan con Black-Scholes con el tiempo que les resta.
import { precioBS, griegas } from './valuar.js';

const MS_POR_ANIO = 365 * 24 * 60 * 60 * 1000;
const MULTIPLICADOR = 100; // 1 contrato = 100 acciones
const EPS_T = 1e-9; // dos T que difieren menos que esto se consideran el mismo vencimiento
const EPS_PL = 1e-12;
const PUNTOS_REJILLA = 4000;

// ---------- Validación ----------

// Valida y normaliza las piernas (estructura, sin mercado). Devuelve una copia normalizada.
export const validarPiernas = (piernas) => {
    if (!Array.isArray(piernas) || piernas.length === 0) {
        throw new RangeError('piernas debe ser un arreglo con al menos una pierna.');
    }
    return piernas.map((p, i) => {
        const et = `piernas[${i}]`;
        if (p === null || typeof p !== 'object') {
            throw new RangeError(`${et} debe ser un objeto.`);
        }
        const accion = String(p.accion ?? '').trim().toUpperCase();
        if (!['COMPRA', 'VENTA'].includes(accion)) {
            throw new RangeError(`${et}.accion debe ser COMPRA o VENTA.`);
        }
        const tipo = String(p.tipo ?? '').trim().toUpperCase();
        if (!['CALL', 'PUT'].includes(tipo)) {
            throw new RangeError(`${et}.tipo debe ser CALL o PUT.`);
        }
        const strike = Number(p.strike);
        if (!(strike > 0) || !Number.isFinite(strike)) {
            throw new RangeError(`${et}.strike debe ser un número mayor a 0.`);
        }
        const cantidad = Number(p.cantidad);
        if (!Number.isInteger(cantidad) || cantidad < 1) {
            throw new RangeError(`${et}.cantidad debe ser un entero mayor o igual a 1.`);
        }

        let prima = null;
        if (p.prima !== undefined && p.prima !== null) {
            prima = Number(p.prima);
            if (!Number.isFinite(prima) || prima < 0) {
                throw new RangeError(`${et}.prima debe ser un número mayor o igual a 0.`);
            }
        }
        let iv = null;
        if (p.iv !== undefined && p.iv !== null) {
            iv = Number(p.iv);
            if (!(iv > 0) || !Number.isFinite(iv)) {
                throw new RangeError(`${et}.iv debe ser un número mayor a 0.`);
            }
        }
        let T = null;
        if (p.T !== undefined && p.T !== null) {
            T = Number(p.T);
            if (!(T > 0) || !Number.isFinite(T)) {
                throw new RangeError(`${et}.T debe ser un número mayor a 0 (años).`);
            }
        }

        return {
            accion,
            tipo,
            strike,
            cantidad,
            prima,
            iv,
            T,
            fecha_vencimiento: p.fecha_vencimiento ?? null,
            signo: accion === 'COMPRA' ? 1 : -1,
        };
    });
};

// Valida y normaliza el mercado.
const validarMercado = (mercado) => {
    if (mercado === null || typeof mercado !== 'object') {
        throw new RangeError('mercado debe ser un objeto.');
    }
    const S = Number(mercado.precio_subyacente);
    if (!(S > 0) || !Number.isFinite(S)) {
        throw new RangeError('mercado.precio_subyacente debe ser un número mayor a 0.');
    }
    const r = Number(mercado.tasa_libre_riesgo);
    if (!Number.isFinite(r)) {
        throw new RangeError('mercado.tasa_libre_riesgo debe ser numérica (ej. 0.05).');
    }
    const q = mercado.dividendos === undefined || mercado.dividendos === null ? 0 : Number(mercado.dividendos);
    if (!Number.isFinite(q)) {
        throw new RangeError('mercado.dividendos debe ser numérico.');
    }
    let volatilidad = null;
    if (mercado.volatilidad !== undefined && mercado.volatilidad !== null) {
        volatilidad = Number(mercado.volatilidad);
        if (!(volatilidad > 0) || !Number.isFinite(volatilidad)) {
            throw new RangeError('mercado.volatilidad debe ser un número mayor a 0 (ej. 0.30).');
        }
    }
    let T = null;
    if (mercado.T !== undefined && mercado.T !== null) {
        T = Number(mercado.T);
        if (!(T > 0) || !Number.isFinite(T)) {
            throw new RangeError('mercado.T debe ser un número mayor a 0 (años).');
        }
    }
    let referencia = new Date();
    if (mercado.fecha_referencia) {
        referencia = new Date(mercado.fecha_referencia);
        if (isNaN(referencia)) throw new RangeError('mercado.fecha_referencia no es una fecha válida.');
    }
    return { S, r, q, volatilidad, T, fecha_vencimiento: mercado.fecha_vencimiento ?? null, referencia };
};

const aniosHasta = (fecha, referencia, etiqueta) => {
    const f = new Date(fecha);
    if (isNaN(f)) throw new RangeError(`${etiqueta} no es una fecha válida.`);
    return (f.getTime() - referencia.getTime()) / MS_POR_ANIO;
};

// T de una pierna: su T > su fecha_vencimiento > mercado.T > mercado.fecha_vencimiento
const tiempoPierna = (pierna, mercado, i) => {
    let T;
    if (pierna.T !== null) T = pierna.T;
    else if (pierna.fecha_vencimiento) T = aniosHasta(pierna.fecha_vencimiento, mercado.referencia, `piernas[${i}].fecha_vencimiento`);
    else if (mercado.T !== null) T = mercado.T;
    else if (mercado.fecha_vencimiento) T = aniosHasta(mercado.fecha_vencimiento, mercado.referencia, 'mercado.fecha_vencimiento');
    else throw new RangeError(`piernas[${i}]: falta T o fecha_vencimiento (en la pierna o en el mercado).`);
    if (!(T > 0)) throw new RangeError(`piernas[${i}]: el vencimiento debe ser futuro (T > 0).`);
    return T;
};

// ---------- Valuación ----------

// Valor de una opción por acción con t años restantes (t = 0 → valor intrínseco).
const valorPata = (tipo, S, K, t, r, sigma, q) => {
    if (t <= EPS_T) return tipo === 'CALL' ? Math.max(S - K, 0) : Math.max(K - S, 0);
    if (S <= 0) return tipo === 'CALL' ? 0 : K * Math.exp(-r * t); // log(0) no existe
    return precioBS(tipo, S, K, t, r, sigma, q);
};

// Completa cada pierna con T, volatilidad, prima (mercado o modelo) y griegas.
export const valuarPiernas = (piernas, mercado) => {
    const m = validarMercado(mercado);
    return valuarInterno(validarPiernas(piernas), m);
};

const valuarInterno = (piernasValidas, m) =>
    piernasValidas.map((p, i) => {
        const T = tiempoPierna(p, m, i);
        const sigma = p.iv ?? m.volatilidad;
        if (sigma === null) {
            throw new RangeError(`piernas[${i}]: falta la volatilidad (iv en la pierna o mercado.volatilidad).`);
        }
        const primaModelo = precioBS(p.tipo, m.S, p.strike, T, m.r, sigma, m.q);
        return {
            ...p,
            T,
            volatilidad: sigma,
            prima: p.prima ?? primaModelo,
            prima_modelo: primaModelo,
            prima_origen: p.prima === null ? 'MODELO' : 'MERCADO',
            griegas: griegas(p.tipo, m.S, p.strike, T, m.r, sigma, m.q),
        };
    });

// Deja lista la entrada: piernas valuadas + mercado normalizado.
const preparar = (piernas, mercado) => {
    const m = validarMercado(mercado);
    return { legs: valuarInterno(validarPiernas(piernas), m), m };
};

// ---------- P/L ----------

const menorT = (legs) => Math.min(...legs.map((p) => p.T));

// P/L por acción al vencimiento más cercano para un precio final S.
const plVencimiento = (legs, m, S, Tmin) => {
    let total = 0;
    for (const p of legs) {
        const restante = p.T - Tmin;
        total += p.signo * p.cantidad * (valorPata(p.tipo, S, p.strike, restante, m.r, p.volatilidad, m.q) - p.prima);
    }
    return total;
};

// P/L por acción de hoy (mark-to-market con el tiempo completo de cada pata).
const plHoy = (legs, m, S) => {
    let total = 0;
    for (const p of legs) {
        total += p.signo * p.cantidad * (valorPata(p.tipo, S, p.strike, p.T, m.r, p.volatilidad, m.q) - p.prima);
    }
    return total;
};

const validarPrecio = (precio) => {
    const S = Number(precio);
    if (!Number.isFinite(S) || S < 0) throw new RangeError('precioFinal debe ser un número mayor o igual a 0.');
    return S;
};

// P/L por acción al vencimiento (el más cercano) si el subyacente termina en precioFinal.
export const pagoVencimiento = (piernas, mercado, precioFinal) => {
    const { legs, m } = preparar(piernas, mercado);
    return plVencimiento(legs, m, validarPrecio(precioFinal), menorT(legs));
};

// P/L por acción de hoy si el subyacente estuviera en precioFinal.
export const pagoHoy = (piernas, mercado, precioFinal) => {
    const { legs, m } = preparar(piernas, mercado);
    return plHoy(legs, m, validarPrecio(precioFinal));
};

// ---------- Análisis ----------

// Rejilla ordenada de precios: uniforme en [0, hi] más 0, S y todos los strikes.
const construirRejilla = (legs, m, hi) => {
    const set = new Set([0, m.S, hi, ...legs.map((p) => p.strike)]);
    for (let i = 0; i <= PUNTOS_REJILLA; i++) set.add((hi * i) / PUNTOS_REJILLA);
    return [...set].sort((a, b) => a - b);
};

// Raíz de f en [a, b] por bisección (f(a) y f(b) de signo contrario).
const biseccion = (f, a, b) => {
    let fa = f(a);
    for (let i = 0; i < 100; i++) {
        const mid = (a + b) / 2;
        const fm = f(mid);
        if (fm === 0) return mid;
        if ((fa < 0) === (fm < 0)) { a = mid; fa = fm; } else { b = mid; }
    }
    return (a + b) / 2;
};

const sumaPor = (legs, campo) => legs.reduce((acc, p) => acc + p.signo * p.cantidad * p.griegas[campo], 0);

// Análisis completo de la posición: crédito neto, breakevens, ganancia/pérdida máxima (o ilimitada),
// griegas netas y totales por contrato (×100).
export const analizarPosicion = (piernas, mercado) => {
    const { legs, m } = preparar(piernas, mercado);
    const Tmin = menorT(legs);
    const f = (S) => plVencimiento(legs, m, S, Tmin);

    // Crédito neto = primas vendidas − primas compradas (positivo = crédito)
    const creditoNeto = legs.reduce((acc, p) => acc - p.signo * p.cantidad * p.prima, 0);

    // Pendiente final = Σ signo · cantidad de las patas CALL (los puts no son ilimitados)
    const pendienteFinal = legs.filter((p) => p.tipo === 'CALL').reduce((acc, p) => acc + p.signo * p.cantidad, 0);
    const gananciaIlimitada = pendienteFinal > 0;
    const perdidaIlimitada = pendienteFinal < 0;

    // Barrido del P/L al vencimiento
    const hi = Math.max(m.S, ...legs.map((p) => p.strike)) * 3;
    const rejilla = construirRejilla(legs, m, hi);
    const valores = rejilla.map(f);

    let iMax = 0;
    let iMin = 0;
    for (let i = 1; i < rejilla.length; i++) {
        if (valores[i] > valores[iMax] + EPS_PL) iMax = i;
        if (valores[i] < valores[iMin] - EPS_PL) iMin = i;
    }

    // Breakevens: ceros de la curva (cruces de signo entre nodos, refinados por bisección)
    const breakevens = [];
    const agregar = (x) => {
        if (!breakevens.some((b) => Math.abs(b - x) < 1e-6)) breakevens.push(x);
    };
    for (let i = 0; i < rejilla.length; i++) {
        if (Math.abs(valores[i]) < 1e-10) {
            agregar(rejilla[i]);
        } else if (i < rejilla.length - 1 && Math.abs(valores[i + 1]) >= 1e-10 && (valores[i] < 0) !== (valores[i + 1] < 0)) {
            agregar(biseccion(f, rejilla[i], rejilla[i + 1]));
        }
    }
    // Cola lineal: si la curva aún no cruza el cero en `hi` y la pendiente lo lleva a cruzarlo después
    const fHi = valores[valores.length - 1];
    if (pendienteFinal !== 0 && fHi * pendienteFinal < 0) agregar(hi - fHi / pendienteFinal);
    breakevens.sort((a, b) => a - b);

    const maxGanancia = gananciaIlimitada ? null : valores[iMax];
    const maxPerdida = perdidaIlimitada ? null : valores[iMin];
    const porContrato = (x) => (x === null ? null : x * MULTIPLICADOR);

    const griegasNetas = {
        delta: sumaPor(legs, 'delta'),
        gamma: sumaPor(legs, 'gamma'),
        vega: sumaPor(legs, 'vega'),
        theta: sumaPor(legs, 'theta'),
        rho: sumaPor(legs, 'rho'),
    };

    // Avisos
    const avisos = [];
    const distintos = legs.some((p) => Math.abs(p.T - Tmin) > EPS_T);
    if (distintos) {
        avisos.push(
            `Las patas tienen vencimientos distintos: el P/L "al vencimiento" se mide en el más cercano (T = ${Tmin.toFixed(4)} años) ` +
            'y los máximos, mínimos y breakevens son aproximados (se calculan sobre una rejilla de precios).'
        );
    }
    if (perdidaIlimitada) avisos.push('Pérdida ilimitada: la posición pierde sin límite si el precio sube mucho.');
    const neto = (tipo) => legs.filter((p) => p.tipo === tipo).reduce((acc, p) => acc + p.signo * p.cantidad, 0);
    if (neto('CALL') < 0 || neto('PUT') < 0) {
        avisos.push('Hay patas vendidas sin cobertura completa: algunos brokers (ej. Alpaca) pueden rechazar la orden.');
    }
    const delModelo = legs.map((p, i) => (p.prima_origen === 'MODELO' ? i : null)).filter((i) => i !== null);
    if (delModelo.length) {
        avisos.push(`Primas calculadas con Black-Scholes (no de mercado) en las piernas: ${delModelo.join(', ')}.`);
    }

    return {
        piernas: legs,
        vencimiento_referencia: { T: Tmin, vencimientos_distintos: distintos },
        credito_neto: creditoNeto,
        breakevens,
        max_ganancia: maxGanancia,
        precio_max_ganancia: gananciaIlimitada ? null : rejilla[iMax],
        max_perdida: maxPerdida,
        precio_max_perdida: perdidaIlimitada ? null : rejilla[iMin],
        ganancia_ilimitada: gananciaIlimitada,
        perdida_ilimitada: perdidaIlimitada,
        pendiente_final: pendienteFinal,
        griegas_netas: griegasNetas,
        por_contrato: {
            credito_neto: creditoNeto * MULTIPLICADOR,
            max_ganancia: porContrato(maxGanancia),
            max_perdida: porContrato(maxPerdida),
            griegas_netas: Object.fromEntries(
                Object.entries(griegasNetas).map(([k, v]) => [k, v * MULTIPLICADOR])
            ),
        },
        avisos,
    };
};

// ---------- Curva y escenarios ----------

// Curva de P/L (por acción) con precios de 60% a 140% de S: al vencimiento y de hoy.
export const curvaPL = (piernas, mercado, { desde = 0.6, hasta = 1.4, puntos = 41 } = {}) => {
    if (!(desde > 0) || !(hasta > desde)) throw new RangeError('desde y hasta deben cumplir 0 < desde < hasta.');
    if (!Number.isInteger(puntos) || puntos < 2 || puntos > 1000) {
        throw new RangeError('puntos debe ser un entero entre 2 y 1000.');
    }
    const { legs, m } = preparar(piernas, mercado);
    const Tmin = menorT(legs);
    const curva = [];
    for (let i = 0; i < puntos; i++) {
        const precio = m.S * (desde + ((hasta - desde) * i) / (puntos - 1));
        curva.push({
            precio,
            pl_vencimiento: plVencimiento(legs, m, precio, Tmin),
            pl_hoy: plHoy(legs, m, precio),
        });
    }
    return curva;
};

// Escenarios: precio −10%, −5%, 0, +5%, +10% y volatilidad +20 y −10 puntos (P/L por acción).
// En los de volatilidad las primas pagadas/cobradas NO cambian; solo se revalúan las patas.
export const escenarios = (piernas, mercado) => {
    const { legs, m } = preparar(piernas, mercado);
    const Tmin = menorT(legs);

    const porPrecio = [-0.10, -0.05, 0, 0.05, 0.10].map((cambio) => {
        const precio = m.S * (1 + cambio);
        return {
            cambio_precio: cambio,
            precio,
            pl_vencimiento: plVencimiento(legs, m, precio, Tmin),
            pl_hoy: plHoy(legs, m, precio),
        };
    });

    const porVolatilidad = [0.20, -0.10].map((cambio) => {
        // piso de 0.01 para que la volatilidad nunca sea ≤ 0
        const movidas = legs.map((p) => ({ ...p, volatilidad: Math.max(p.volatilidad + cambio, 0.01) }));
        return {
            cambio_volatilidad: cambio,
            pl_vencimiento: plVencimiento(movidas, m, m.S, Tmin),
            pl_hoy: plHoy(movidas, m, m.S),
        };
    });

    return { precio: porPrecio, volatilidad: porVolatilidad };
};

// Matriz de P/L (por acción) lista para graficar. Filas = precios (de `desde` a `hasta` veces S).
// eje 'DIAS': columnas = tiempo transcurrido, de hoy (0) hasta el vencimiento más cercano; cada pata se
//   valúa con el tiempo que le resta (la última columna coincide con el P/L al vencimiento).
// eje 'VOLATILIDAD': columnas = cambios de volatilidad (en puntos decimales, ej. 0.10 = +10 puntos) con
//   P/L de hoy; piso de 0.01 en la volatilidad aplicada. Las primas pagadas/cobradas no cambian.
export const matrizPL = (
    piernas,
    mercado,
    { eje = 'DIAS', desde = 0.6, hasta = 1.4, puntos = 21, columnas = 5, cambios = [-0.10, -0.05, 0, 0.10, 0.20] } = {}
) => {
    const ejeNormal = String(eje).trim().toUpperCase();
    if (!['DIAS', 'VOLATILIDAD'].includes(ejeNormal)) throw new RangeError('eje debe ser DIAS o VOLATILIDAD.');
    if (!(desde > 0) || !(hasta > desde)) throw new RangeError('desde y hasta deben cumplir 0 < desde < hasta.');
    if (!Number.isInteger(puntos) || puntos < 2 || puntos > 201) {
        throw new RangeError('puntos debe ser un entero entre 2 y 201.');
    }
    const { legs, m } = preparar(piernas, mercado);
    const Tmin = menorT(legs);
    const precios = Array.from({ length: puntos }, (_, i) => m.S * (desde + ((hasta - desde) * i) / (puntos - 1)));

    if (ejeNormal === 'DIAS') {
        if (!Number.isInteger(columnas) || columnas < 2 || columnas > 60) {
            throw new RangeError('columnas debe ser un entero entre 2 y 60.');
        }
        const transcurridos = Array.from({ length: columnas }, (_, i) => (Tmin * i) / (columnas - 1));
        const valores = precios.map((S) =>
            transcurridos.map((tr) =>
                legs.reduce(
                    (acc, p) =>
                        acc + p.signo * p.cantidad * (valorPata(p.tipo, S, p.strike, p.T - tr, m.r, p.volatilidad, m.q) - p.prima),
                    0
                )
            )
        );
        return {
            eje: 'DIAS',
            T_referencia: Tmin,
            precios,
            columnas: transcurridos.map((tr) => ({ dias: tr * 365 })),
            valores,
        };
    }

    if (!Array.isArray(cambios) || cambios.length < 1 || cambios.length > 30 || !cambios.every((c) => Number.isFinite(c))) {
        throw new RangeError('cambios debe ser un arreglo de 1 a 30 números (ej. [-0.1, 0, 0.2]).');
    }
    const valores = precios.map((S) =>
        cambios.map((c) =>
            plHoy(
                legs.map((p) => ({ ...p, volatilidad: Math.max(p.volatilidad + c, 0.01) })),
                m,
                S
            )
        )
    );
    return {
        eje: 'VOLATILIDAD',
        T_referencia: Tmin,
        precios,
        columnas: cambios.map((c) => ({ cambio_volatilidad: c })),
        valores,
    };
};

// ---------- Ratio Spread / Backspread (reglas de CLAUDE.md) ----------

// Traduce variante, tipo, K1, K2 y ratio a piernas.
// RATIO: COMPRA `corto` en K1 y VENTA `largo` en K2. BACKSPREAD: VENTA `corto` en K1 y COMPRA `largo` en K2.
// Calls: K1 < K2. Puts: K1 > K2. Ratio por defecto 1:2, enteros ≥ 1 y distintos.
export const construirPiernasRatio = ({ variante, tipo, k1, k2, ratio = { corto: 1, largo: 2 }, fecha_vencimiento } = {}) => {
    const v = String(variante ?? '').trim().toUpperCase();
    if (!['RATIO', 'BACKSPREAD'].includes(v)) throw new RangeError('variante debe ser RATIO o BACKSPREAD.');
    const t = String(tipo ?? '').trim().toUpperCase();
    if (!['CALL', 'PUT'].includes(t)) throw new RangeError('tipo debe ser CALL o PUT.');
    const K1 = Number(k1);
    const K2 = Number(k2);
    if (!(K1 > 0) || !(K2 > 0)) throw new RangeError('k1 y k2 deben ser números mayores a 0.');
    if (K1 === K2) throw new RangeError('k1 y k2 no pueden ser iguales.');
    if (t === 'CALL' && !(K1 < K2)) throw new RangeError('En calls se requiere k1 < k2.');
    if (t === 'PUT' && !(K1 > K2)) throw new RangeError('En puts se requiere k1 > k2.');
    const n1 = Number(ratio?.corto);
    const n2 = Number(ratio?.largo);
    if (!Number.isInteger(n1) || !Number.isInteger(n2) || n1 < 1 || n2 < 1) {
        throw new RangeError('ratio.corto y ratio.largo deben ser enteros mayores o iguales a 1.');
    }
    if (n1 === n2) throw new RangeError('ratio.corto y ratio.largo deben ser distintos.');

    const accion1 = v === 'RATIO' ? 'COMPRA' : 'VENTA';
    const accion2 = v === 'RATIO' ? 'VENTA' : 'COMPRA';
    return [
        { accion: accion1, tipo: t, strike: K1, cantidad: n1, prima: null, fecha_vencimiento: fecha_vencimiento ?? null },
        { accion: accion2, tipo: t, strike: K2, cantidad: n2, prima: null, fecha_vencimiento: fecha_vencimiento ?? null },
    ];
};

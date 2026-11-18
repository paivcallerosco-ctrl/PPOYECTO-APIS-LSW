// Prueba del top 5 de Gamma Scalping (/recomendaciones) con datos simulados de Alpaca: no usa red ni llaves.
// Se ejecuta con: npm run test:gamma
import * as alpaca from '../src/api/v2/services/brokers/alpaca.adapter.js';
import { recomendarGammaScalping } from '../src/api/v2/services/gammaScalpingRecomendar.service.js';
import { analizar } from '../src/api/v2/services/gammaScalping.service.js';
import { precioBS } from '../src/api/v2/quant/valuar.js';
import { construirOCC } from '../src/api/v2/utils/occ.js';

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

// ---------- Datos simulados ----------
// ticker: { spot, hv (volatilidad con la que se mueve de verdad), iv (la que cobra el mercado), spread }
const MUNDO = {
    MOVIDA: { spot: 100, hv: 0.60, iv: 0.35, spread: 0.04 },   // se mueve mucho más de lo que cobran: la mejor
    BUENA: { spot: 200, hv: 0.45, iv: 0.35, spread: 0.05 },
    JUSTA: { spot: 150, hv: 0.35, iv: 0.35, spread: 0.05 },
    CARA: { spot: 120, hv: 0.20, iv: 0.40, spread: 0.05 },     // IV muy por encima de HV: mala
    ILIQUIDA: { spot: 80, hv: 0.70, iv: 0.30, spread: 0.40 },  // gran ventaja pero spread del 40%: se descarta
    CALMA: { spot: 90, hv: 0.12, iv: 0.30, spread: 0.05 },
    OTRA1: { spot: 110, hv: 0.40, iv: 0.33, spread: 0.06 },
    OTRA2: { spot: 60, hv: 0.38, iv: 0.36, spread: 0.06 },
    OTRA3: { spot: 130, hv: 0.43, iv: 0.34, spread: 0.05 },
    OTRA4: { spot: 170, hv: 0.42, iv: 0.35, spread: 0.05 },
    OTRA5: { spot: 95, hv: 0.39, iv: 0.34, spread: 0.05 },
};
const universo = Object.keys(MUNDO);

// Generador con semilla para que la prueba sea reproducible
let semilla = 2024;
const rnd = () => {
    semilla = (semilla * 1664525 + 1013904223) >>> 0;

    return semilla / 4294967296;
};
const normal = () => Math.sqrt(-2 * Math.log(Math.max(rnd(), 1e-12))) * Math.cos(2 * Math.PI * rnd());

const barrasDe = ({ spot, hv }) => {
    const n = 70;
    const cierres = [spot];

    for (let i = 1; i < n; i++) cierres.push(cierres[i - 1] * Math.exp(-0.5 * (hv ** 2) / 252 + (hv / Math.sqrt(252)) * normal()));
    const escala = spot / cierres[n - 1]; // el último cierre es el precio de hoy

    return cierres.map((c0) => {
        const c = c0 * escala;
        const rango = c * (hv / Math.sqrt(252)) * 0.8;

        return { o: c, h: c + rango / 2, l: c - rango / 2, c, v: 5_000_000 };
    });
};

const fechaEn = (dias) => new Date(Date.now() + dias * 86400000).toISOString().slice(0, 10);

const cadenaDe = (ticker) => {
    const { spot, iv, spread } = MUNDO[ticker];
    const snapshots = {};

    for (const dias of [26, 40]) {
        const fecha = fechaEn(dias);
        const T = dias / 365;

        for (let k = Math.round(spot * 0.92); k <= Math.round(spot * 1.08); k++) {
            for (const tipo of ['CALL', 'PUT']) {
                const medio = precioBS(tipo, spot, k, T, 0.05, iv);

                if (medio < 0.05) continue;
                snapshots[construirOCC({ ticker, fecha_vencimiento: fecha, tipo, strike: k })] = {
                    latestQuote: { bp: medio * (1 - spread / 2), ap: medio * (1 + spread / 2) },
                    dailyBar: { v: tipo === 'CALL' ? 120 : 100 },
                    impliedVolatility: iv,
                    greeks: { delta: null },
                };
            }
        }
    }

    return { snapshots };
};

// Se sustituye la llamada a Alpaca por la cadena simulada
alpaca.obtenerCadena = async (ticker) => cadenaDe(ticker);

const spots = Object.fromEntries(universo.map((t) => [t, MUNDO[t].spot]));
const barras = Object.fromEntries(universo.map((t) => [t, barrasDe(MUNDO[t])]));

const main = async () => {
    console.log('\nTop 5 de Gamma Scalping con datos simulados');
    const res = await recomendarGammaScalping({ universo, spots, barras, poder_compra: 100000 });
    const tickers = res.empresas.map((e) => e.ticker);

    console.log(`  → ${res.empresas.map((e) => `${e.lugar}.${e.ticker}(${e.puntaje})`).join('  ')}`);

    probar('Regresa 5 empresas ordenadas de mayor a menor puntaje', () => {
        afirmar(res.empresas.length === 5, `se esperaban 5 y llegaron ${res.empresas.length}`);
        res.empresas.forEach((e, i) => {
            afirmar(e.lugar === i + 1, 'lugar incorrecto');
            if (i > 0) afirmar(res.empresas[i - 1].puntaje >= e.puntaje, 'no está ordenado por puntaje');
        });
    });

    probar('La acción que más se mueve contra lo que cobran queda en primer lugar y con ventaja', () => {
        afirmar(tickers[0] === 'MOVIDA', `el primero fue ${tickers[0]}`);
        afirmar(res.empresas[0].con_ventaja === true, 'debía tener ventaja');
        afirmar(res.empresas[0].metricas.ventaja_vol > 0.3, 'la ventaja debía ser grande');
    });

    probar('La acción ilíquida (spread 40%) se descarta aunque tenga gran ventaja', () => {
        afirmar(!tickers.includes('ILIQUIDA'), 'ILIQUIDA no debía estar en el top');
        afirmar(res.descartadas.some((d) => d.ticker === 'ILIQUIDA'), 'debía aparecer en descartadas');
    });

    probar('Todas las empresas recomendadas cumplen HV mayor que IV', () => {
        afirmar(res.empresas.every((e) => e.con_ventaja === true && e.metricas.ventaja_vol > 0), 'hay una recomendación sin ventaja de volatilidad');
        afirmar(!tickers.includes('CARA') && !tickers.includes('CALMA') && !tickers.includes('JUSTA'), 'entró una empresa sin HV > IV');
        afirmar(res.descartadas.some((d) => d.ticker === 'CARA' && d.motivo.includes('no supera la IV')), 'CARA debe explicar por qué se descartó');
    });

    probar('Cada empresa trae contrato, cobertura, métricas, backtest y body_para_guardar', () => {
        for (const e of res.empresas) {
            afirmar(e.contrato.call.occ && e.contrato.put.occ, `${e.ticker}: faltan los símbolos OCC`);
            afirmar(e.contrato.debito_por_contrato > 0, `${e.ticker}: débito inválido`);
            afirmar(e.contrato.call.volumen > 0 && e.contrato.put.volumen > 0, `${e.ticker}: falta volumen de alguna pierna`);
            afirmar(e.metricas.volumen_minimo_opciones > 0, `${e.ticker}: falta volumen mínimo de opciones`);
            afirmar(Number.isInteger(e.cobertura.acciones_iniciales), `${e.ticker}: acciones no enteras`);
            afirmar(e.cobertura.precio_rebalanceo_baja < e.precio && e.cobertura.precio_rebalanceo_sube > e.precio, `${e.ticker}: niveles de rebalanceo`);
            afirmar(e.metricas.volatilidad_equilibrio > 0 && e.metricas.movimiento_breakeven_dia > 0, `${e.ticker}: faltan métricas`);
            afirmar(Number.isFinite(e.backtest.pl_total) && e.backtest.dias >= 5, `${e.ticker}: backtest`);
            afirmar(e.monte_carlo.probabilidad_ganancia >= 0 && e.monte_carlo.probabilidad_ganancia <= 1, `${e.ticker}: Monte Carlo`);
            afirmar(e.body_para_guardar.estructura === 'STRADDLE', `${e.ticker}: body`);
        }
    });

    probar('El contrato es un straddle ATM a 21–50 días', () => {
        for (const e of res.empresas) {
            afirmar(Math.abs(e.contrato.strike - e.precio) / e.precio < 0.02, `${e.ticker}: strike lejos del dinero`);
            afirmar(e.contrato.dias_al_vencimiento >= 21 && e.contrato.dias_al_vencimiento <= 50, `${e.ticker}: vencimiento fuera de ventana`);
        }
    });

    probar('El body_para_guardar funciona tal cual en /analizar y da la misma cobertura (±1 acción)', () => {
        for (const e of res.empresas) {
            const a = analizar(e.body_para_guardar);
            const dif = Math.abs(a.gamma_scalping_info.acciones_requeridas_para_delta_neutral - e.cobertura.acciones_iniciales);
            afirmar(dif <= 1, `${e.ticker}: /analizar dio ${a.gamma_scalping_info.acciones_requeridas_para_delta_neutral} y la recomendación ${e.cobertura.acciones_iniciales}`);
            afirmar(a.perfil_gamma.gamma_neta > 0, `${e.ticker}: debía ser largo gamma`);
        }
    });

    const chico = await recomendarGammaScalping({ universo, spots, barras, poder_compra: 300 });

    probar('Poder de compra de 300 USD: ningún straddle cabe y todas se explican en descartadas', () => {
        afirmar(chico.empresas.length === 0, `llegaron ${chico.empresas.length} empresas`);
        afirmar(chico.descartadas.length >= universo.length, 'las descartadas deben explicar por qué');
    });

    const sinLimite = await recomendarGammaScalping({ universo, spots, barras, poder_compra: null });

    probar('Sin poder de compra (null) no filtra por capital', () => {
        afirmar(sinLimite.empresas.length === 5, 'debía regresar 5 empresas');
    });

    // ---------- Resumen ----------
    const total = aprobadas + fallas.length;
    console.log(`\n${aprobadas}/${total} pruebas pasaron.`);
    if (fallas.length) {
        console.log(`Fallaron: ${fallas.join(' | ')}`);
        process.exit(1);
    }
    console.log('Recomendación de gamma scalping correcta.');
};

main().catch((error) => {
    console.error(error);
    process.exit(1);
});

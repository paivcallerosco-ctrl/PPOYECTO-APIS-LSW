// Pruebas del motor de Gamma Scalping. Se ejecuta con: npm run test:gamma
// Imprime ✔/✘ por prueba y termina con código 1 si alguna falla (para no hacer commit en rojo).
import { valuarPiernas } from '../src/api/v1/quant/multipierna.js';
import {
    volatilidadRealizada,
    volatilidadParkinson,
    perfilGamma,
    accionesDeCobertura,
    nivelesRebalanceo,
    simularCobertura,
    monteCarloGamma,
    plEsperadoDiario,
    griegasNetasPosicion,
} from '../src/api/v1/quant/gammaScalping.js';

// ---------- Mini marco de pruebas (igual que probar-multipierna.js) ----------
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

// ---------- Caso de referencia (experto-finanzas.md): S=100, r=0.05, σ=0.30, straddle K100 a 0.25 años ----------
const mercado = { precio_subyacente: 100, T: 0.25, tasa_libre_riesgo: 0.05, volatilidad: 0.30 };
const m = { S: 100, r: 0.05, q: 0 };
const straddle = valuarPiernas(
    [
        { accion: 'COMPRA', tipo: 'CALL', strike: 100, cantidad: 1 },
        { accion: 'COMPRA', tipo: 'PUT', strike: 100, cantidad: 1 },
    ],
    mercado
);

console.log('\nPerfil de gamma (straddle K100, S=100, T=0.25, σ=30%)');

probar('Griegas netas: Δ 0.126, Γ 0.0525, θ −0.065 por día', () => {
    const g = griegasNetasPosicion(straddle, m.S, m.r, m.q);
    cerca(g.delta, 0.126, 0.001, 'delta');
    cerca(g.gamma, 0.0525, 0.0005, 'gamma');
    cerca(g.theta, -0.065, 0.001, 'theta');
});

probar('Cobertura inicial: vender 13 acciones', () => {
    const g = griegasNetasPosicion(straddle, m.S, m.r, m.q);
    const c = accionesDeCobertura(g.delta, 0);
    afirmar(c.objetivo === -13, `se esperaban −13 acciones y salió ${c.objetivo}`);
    afirmar(c.ajuste === -13, 'el ajuste desde 0 debe ser −13');
    afirmar(accionesDeCobertura(g.delta, -13).ajuste === 0, 'ya cubierto: ajuste 0');
});

probar('Movimiento de $3: P/L gamma ≈ +23.64 y costo de theta ≈ −6.49 por contrato', () => {
    const p = perfilGamma(straddle, m);
    const tres = p.pl_gamma_por_movimiento.find((x) => x.movimiento === 3);
    cerca(tres.pl_gamma, 23.64, 0.3, 'P/L gamma de $3');
    cerca(p.theta_dia_por_contrato, -6.49, 0.1, 'theta por contrato');
});

probar('Movimiento de equilibrio diario ≈ S·σ/√252 y volatilidad de equilibrio ≈ la implícita', () => {
    const p = perfilGamma(straddle, m);
    cerca(p.movimiento_breakeven_dia, (100 * 0.30) / Math.sqrt(252), 0.15, 'movimiento de equilibrio');
    cerca(p.volatilidad_equilibrio, 0.30, 0.03, 'volatilidad de equilibrio');
});

probar('Niveles de rebalanceo: simétricos alrededor del precio y a gamma·ΔS = umbral', () => {
    const n = nivelesRebalanceo(straddle, m, 10, -13);
    afirmar(n.precio_baja < 100 && n.precio_sube > 100, 'los niveles deben rodear al precio');
    cerca(n.movimiento_por_umbral, 10 / (0.0525 * 100), 0.2, 'movimiento por umbral');
});

probar('Una pierna vendida (short gamma) tiene gamma negativa y sin movimiento de equilibrio', () => {
    const corto = valuarPiernas([{ accion: 'VENTA', tipo: 'CALL', strike: 100, cantidad: 1 }], mercado);
    const p = perfilGamma(corto, m);
    afirmar(p.gamma_neta < 0, 'la gamma debía ser negativa');
    afirmar(p.movimiento_breakeven_dia === null, 'no hay equilibrio para short gamma');
});

console.log('\nVolatilidad realizada');

probar('Volatilidad cierre a cierre de una serie conocida', () => {
    // Rendimientos alternando ±1%: desviación ≈ 1% diario → ≈ 15.9% anual
    const c = [100];
    for (let i = 1; i <= 40; i++) c.push(c[i - 1] * (i % 2 ? 1.01 : 1 / 1.01));
    const hv = volatilidadRealizada(c, 20);
    cerca(hv, 0.01 * Math.sqrt(252), 0.01, 'HV');
    afirmar(volatilidadRealizada([100, 101], 20) === null, 'con pocos datos debe regresar null');
});

probar('Parkinson: rango diario constante de 2% → ≈ 2%/(2√ln2)·√252', () => {
    const barras = Array.from({ length: 25 }, () => ({ h: 101, l: 99 }));
    const esperado = Math.sqrt((Math.log(101 / 99) ** 2 / (4 * Math.log(2))) * 252);
    cerca(volatilidadParkinson(barras, 20), esperado, 1e-9, 'Parkinson');
});

console.log('\nSimulación de la cobertura');

const zigzag = (n, paso) => {
    const t = [100];
    for (let i = 1; i <= n; i++) t.push(t[i - 1] * (i % 2 ? 1 + paso : 1 / (1 + paso)));
    return t;
};

probar('Precio quieto: la posición pierde theta (≈ prima × decaimiento) y casi no rebalancea', () => {
    const r = simularCobertura(straddle, m, Array(11).fill(100), { costoPorAccion: 0, costoPorContrato: 0 });
    afirmar(r.pl_total < 0, 'sin movimiento debe perder');
    afirmar(r.rebalanceos <= 2, `rebalanceos inesperados: ${r.rebalanceos}`);
    // 10 días hábiles ≈ 14 días de calendario × theta de 6.5 → entre −60 y −130
    afirmar(r.pl_total > -140 && r.pl_total < -60, `P/L fuera de rango: ${r.pl_total.toFixed(2)}`);
});

probar('Movimiento fuerte y de ida y vuelta (±3%/día): gana por gamma', () => {
    const r = simularCobertura(straddle, m, zigzag(10, 0.03), { costoPorAccion: 0, costoPorContrato: 0 });
    afirmar(r.pl_total > 0, `con 3% diario debía ganar y dio ${r.pl_total.toFixed(2)}`);
    afirmar(r.rebalanceos >= 3, 'debía rebalancear varias veces');
});

probar('Los costos restan al P/L y se separan en el desglose', () => {
    const t = zigzag(10, 0.03);
    const sin = simularCobertura(straddle, m, t, { costoPorAccion: 0, costoPorContrato: 0 });
    const con = simularCobertura(straddle, m, t, { costoPorAccion: 0.01, costoPorContrato: 1 });
    afirmar(con.costos > sin.costos, 'los costos deben ser mayores');
    cerca(con.pl_total, sin.pl_total - con.costos, 1e-6, 'P/L con costos');
    cerca(con.pl_total, con.pl_opciones + con.pl_acciones - con.costos, 1e-6, 'desglose');
});

probar('Umbral 0 rebalancea más veces que umbral 30', () => {
    const t = zigzag(10, 0.02);
    const a = simularCobertura(straddle, m, t, { umbralAcciones: 0 });
    const b = simularCobertura(straddle, m, t, { umbralAcciones: 30 });
    afirmar(a.rebalanceos > b.rebalanceos, `umbral 0: ${a.rebalanceos}, umbral 30: ${b.rebalanceos}`);
});

probar('Entradas inválidas lanzan RangeError', () => {
    lanza(() => simularCobertura(straddle, m, [100]), 'trayectoria', 'trayectoria corta');
    lanza(() => simularCobertura(straddle, m, Array(100).fill(100)), 'vencimiento', 'más días que el vencimiento');
    lanza(() => monteCarloGamma(straddle, m, { volReal: 0 }), 'volReal', 'volReal 0');
    lanza(() => monteCarloGamma(straddle, m, { volReal: 0.3, dias: 0 }), 'dias', 'días 0');
    lanza(() => monteCarloGamma(straddle, m, { volReal: 0.3, trayectorias: 5 }), 'trayectorias', 'pocas trayectorias');
});

console.log('\nMonte Carlo');

probar('Es reproducible: misma semilla, mismo resultado', () => {
    const a = monteCarloGamma(straddle, m, { volReal: 0.3, trayectorias: 300 });
    const b = monteCarloGamma(straddle, m, { volReal: 0.3, trayectorias: 300 });
    cerca(a.pl_medio, b.pl_medio, 1e-12, 'pl_medio');
});

probar('Más volatilidad realizada → más P/L y más probabilidad de ganar (monótono)', () => {
    const v = [0.15, 0.3, 0.45].map((volReal) => monteCarloGamma(straddle, m, { volReal, trayectorias: 800 }));
    afirmar(v[0].pl_medio < v[1].pl_medio && v[1].pl_medio < v[2].pl_medio, 'el P/L medio debía crecer con la volatilidad');
    afirmar(v[0].probabilidad_ganancia < v[2].probabilidad_ganancia, 'la probabilidad de ganar debía crecer');
    afirmar(v[0].pl_medio < 0, 'con HV mitad de la IV debía perder');
    afirmar(v[2].pl_medio > 0, 'con HV 1.5× la IV debía ganar');
});

probar('Con HV = IV el resultado medio es casi cero (el mercado cobra lo justo)', () => {
    const r = monteCarloGamma(straddle, m, { volReal: 0.3, trayectorias: 3000, costoPorAccion: 0, costoPorContrato: 0 });
    // 1 contrato cuesta ≈ 1,700 USD; "casi cero" = menos del 5% de la prima
    afirmar(Math.abs(r.pl_medio) < 0.05 * straddle.reduce((a, p) => a + p.prima, 0) * 100, `P/L medio ${r.pl_medio.toFixed(2)}`);
});

probar('P/L esperado teórico diario ½ΓS²(σr²−σi²)/252 concuerda en signo y magnitud con el Monte Carlo', () => {
    const volReal = 0.45;
    const dias = 10;
    const teorico = plEsperadoDiario(straddle, m, volReal) * 100 * dias;
    const mc = monteCarloGamma(straddle, m, { volReal, dias, trayectorias: 3000, costoPorAccion: 0, costoPorContrato: 0, umbralAcciones: 0 });
    afirmar(teorico > 0 && mc.pl_medio > 0, 'ambos deben ser positivos');
    afirmar(mc.pl_medio / teorico > 0.5 && mc.pl_medio / teorico < 1.6, `razón MC/teórico = ${(mc.pl_medio / teorico).toFixed(2)}`);
});

// ---------- Resumen ----------
const total = aprobadas + fallas.length;
console.log(`\n${aprobadas}/${total} pruebas pasaron.`);
if (fallas.length) {
    console.log(`Fallaron: ${fallas.join(' | ')}`);
    process.exit(1);
}
console.log('Motor de gamma scalping correcto.');

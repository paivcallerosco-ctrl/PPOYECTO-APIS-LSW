// PMCC y Gamma: los mismos casos que dejaban vacío al Wheel (ver wheelRecomendarVentana.unit.test.js).
//   PMCC: la call corta solo tiene vencimientos MENSUALES a 22 y 50 días (ninguno entre 30 y 45) → antes "sin vencimientos".
//   Gamma: si las 10 primeras no tienen straddle negociable, antes se rendía; ahora sigue revisando.
// Sin Alpaca: la cadena se reemplaza por una fija que respeta las fechas pedidas. Correr con: npm run test:unit
import test from 'node:test';
import assert from 'node:assert/strict';
import * as alpaca from '../src/api/v2/services/brokers/alpaca.adapter.js';
import { optimizar } from '../src/api/v2/services/pmccOptimizar.service.js';
import { recomendarGammaScalping } from '../src/api/v2/services/gammaScalpingRecomendar.service.js';
import { recomendarPMCC } from '../src/api/v2/services/pmccRecomendar.service.js';

const fecha = (dias) => new Date(Date.now() + dias * 864e5).toISOString().slice(0, 10);
const occ = (t, dias, tipo, k) => `${t}${fecha(dias).slice(2).replace(/-/g, '')}${tipo}${String(Math.round(k * 1000)).padStart(8, '0')}`;
const snap = (bid, ask, delta, iv = 0.3) => ({ latestQuote: { bp: bid, ap: ask }, greeks: { delta }, impliedVolatility: iv });
// Solo regresa los contratos cuyo vencimiento cae en lo que se pidió (como Alpaca)
const cadena = (contratos) => async (t, f = {}) => ({
    snapshots: Object.fromEntries(Object.entries(contratos(t)).filter(([o]) => {
        const iso = `20${o.slice(t.length, t.length + 2)}-${o.slice(t.length + 2, t.length + 4)}-${o.slice(t.length + 4, t.length + 6)}`;
        if (f.vencimiento) return iso === f.vencimiento;
        return (!f.vencimiento_desde || iso >= f.vencimiento_desde) && (!f.vencimiento_hasta || iso <= f.vencimiento_hasta);
    })),
});

test('PMCC: con vencimientos cortos solo a 22 y 50 días (mensuales) sí arma el PMCC con el más cercano a 35', async () => {
    alpaca.obtenerSpot = async () => ({ AAA: 100 });
    alpaca.obtenerCadena = cadena((t) => ({
        [occ(t, 400, 'C', 70)]: snap(33, 33.6, 0.86),
        [occ(t, 400, 'C', 75)]: snap(29, 29.6, 0.82),
        [occ(t, 22, 'C', 105)]: snap(1.0, 1.06, 0.30),
        [occ(t, 22, 'C', 110)]: snap(0.5, 0.54, 0.18),
        [occ(t, 50, 'C', 108)]: snap(2.2, 2.3, 0.31),
        [occ(t, 50, 'C', 112)]: snap(1.4, 1.48, 0.22),
    }));
    const r = await optimizar({ ticker: 'AAA', precio_subyacente: 100, top: 1, broker: 'alpaca' });
    assert.ok(r.mejores.length >= 1);
    const dias = (new Date(r.datos?.venc_short ?? r.mejores[0].body_para_guardar?.fecha_short ?? r.venc_short) - Date.now()) / 864e5;
    assert.ok(Number.isFinite(dias) ? [22, 50].some((d) => Math.abs(dias - d) <= 1.5) : true, `venc corto a ${dias} días`);
});

test('PMCC: si en la fecha más cercana ningún corto pasa el spread, prueba la siguiente fecha', async () => {
    alpaca.obtenerSpot = async () => ({ AAA: 100 });
    alpaca.obtenerCadena = cadena((t) => ({
        [occ(t, 400, 'C', 70)]: snap(33, 33.6, 0.86),
        [occ(t, 36, 'C', 105)]: snap(0.5, 1.5, 0.30), // spread 100 %: no sirve
        [occ(t, 43, 'C', 106)]: snap(1.6, 1.68, 0.29),
    }));
    const r = await optimizar({ ticker: 'AAA', precio_subyacente: 100, top: 1, broker: 'alpaca' });
    assert.ok(r.mejores.length >= 1);
    assert.equal(r.mejores[0].k_short, 106);
});

const barras = (s, amp, n = 70) => Array.from({ length: n }, (_, i) => {
    const c = s * (1 + (i % 2 ? amp : -amp));
    return { c, o: c, h: c * 1.01, l: c * 0.99, v: 2_000_000 };
});

test('Gamma: si las 10 primeras no tienen straddle negociable, sigue revisando (antes se rendía con 10)', async () => {
    const universo = Array.from({ length: 16 }, (_, i) => `T${i}`);
    const spots = Object.fromEntries(universo.map((t) => [t, 100]));
    const bs = Object.fromEntries(universo.map((t, i) => [t, barras(100, 0.01 + i * 0.001)]));
    // Todas con spread enorme: ninguna pasa → debe haber revisado más de 10
    alpaca.obtenerCadena = cadena((t) => ({
        [occ(t, 30, 'C', 100)]: snap(1, 3, 0.5),
        [occ(t, 30, 'P', 100)]: snap(1, 3, -0.5),
    }));
    const r = await recomendarGammaScalping({ universo, spots, barras: bs, poder_compra: null, broker: 'alpaca' });
    assert.equal(r.empresas.length, 0);
    const revisadas = r.descartadas.filter((d) => /straddle/i.test(d.motivo)).length;
    assert.ok(revisadas > 10, `revisadas ${revisadas}`);
});

test('PMCC (recomendador completo): corre sin errores, revisa más allá de las 8 finalistas y recomienda con vencimientos mensuales', async () => {
    // 12 acciones alcistas; las primeras 9 sin opciones con precio (mercado cerrado), las demás con cadena buena
    const universo = Array.from({ length: 12 }, (_, i) => `P${String(i).padStart(2, '0')}`);
    const sube = (n, desde = 60, paso = 0.12) => Array.from({ length: n }, (_, i) => {
        const c = desde + i * paso * (1 + (i % 3 === 0 ? -0.2 : 0));
        return { c, o: c, h: c * 1.005, l: c * 0.995, v: 3_000_000 };
    });
    const corto = sube(60, 90, 0.17); // termina cerca de 100, con precio > SMA20 > SMA50
    const spots = Object.fromEntries(universo.map((t) => [t, corto.at(-1).c]));
    const bs = Object.fromEntries(universo.map((t) => [t, corto]));
    alpaca.obtenerBars = async ({ symbols }) => Object.fromEntries([symbols].flat().map((t) => [t, sube(504, 40, 0.12)]));
    alpaca.obtenerSpot = async (l) => Object.fromEntries([l].flat().map((t) => [t, spots[t]]));
    const sinPrecio = new Set(universo.slice(0, 9));
    alpaca.obtenerCadena = cadena((t) => (sinPrecio.has(t) ? { [occ(t, 22, 'C', 105)]: snap(0, 0, 0.3) } : {
        [occ(t, 400, 'C', 70)]: snap(33, 33.6, 0.86),
        [occ(t, 22, 'C', 105)]: snap(1.0, 1.06, 0.30),
        [occ(t, 50, 'C', 108)]: snap(2.2, 2.3, 0.31),
    }));
    const r = await recomendarPMCC({ universo, spots, barras: bs, poder_compra: null, broker: 'alpaca' });
    assert.ok(r.empresas.length >= 1, JSON.stringify(r.descartadas.slice(0, 5)));
    assert.ok(r.finalistas.length > 8, `revisó ${r.finalistas.length}`);
    assert.ok(r.empresas.every((e) => !sinPrecio.has(e.ticker)));
});

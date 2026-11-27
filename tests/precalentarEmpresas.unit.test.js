// Precalentado de las empresas del panel de Mercado (src/api/v2/services/precalentarEmpresas.service.js).
// No llama a ningún servidor: se manda un "fetch" falso que anota las rutas. Correr con: npm run test:unit
import test from 'node:test';
import assert from 'node:assert/strict';
import { vencimientosBase, tickersDelPanel, precalentarEmpresas } from '../src/api/v2/services/precalentarEmpresas.service.js';

test('vencimientosBase: los mismos que pide la PWA (mensual ≥ 25 días, mensual ≥ 45 días y LEAPS de enero a > 380 días)', () => {
    // 25-nov-2026: 18-dic queda a 23 días → el primero ≥ 25 es 15-ene (51 d), que también es ≥ 45; LEAPS 21-ene-2028
    assert.deepEqual(vencimientosBase('2026-11-25'), ['2027-01-15', '2028-01-21']);
    // 2-nov-2026: 18-dic (46 d) ≥ 25 y ≥ 45 → uno solo; LEAPS 21-ene-2028 (445 d) porque 15-ene-2027 queda a 74 d
    assert.deepEqual(vencimientosBase('2026-11-02'), ['2026-12-18', '2028-01-21']);
    // 3-ago-2026: 21-ago (18 d) no llega a 25 → 18-sep (46 d) para los dos
    assert.deepEqual(vencimientosBase('2026-08-03'), ['2026-09-18', '2028-01-21']);
});

test('tickersDelPanel: las 5 primeras de cada estrategia, sin repetir y en mayúsculas', () => {
    const r = {
        pmcc: { empresas: [{ ticker: 'aaa' }, { ticker: 'BBB' }] },
        wheel: { empresas: [{ ticker: 'BBB' }, { ticker: 'C1' }, { ticker: 'C2' }, { ticker: 'C3' }, { ticker: 'C4' }, { ticker: 'C5' }] },
        ratio_backspread: { empresas: [] },
        gamma_scalping: null,
    };
    assert.deepEqual(tickersDelPanel(r), ['AAA', 'BBB', 'C1', 'C2', 'C3', 'C4']);
});

test('precalentarEmpresas: pide lo mismo que la PWA para cada empresa (y no truena si algo falla)', async () => {
    const rutas = [];
    const pedir = async (url) => {
        rutas.push(url.replace('http://x/api/v2', ''));
        if (url.includes('/mercado/barras')) {
            return new Response(JSON.stringify({ data: { barras: [{ t: '2026-11-24T05:00:00Z' }, { t: '2026-11-25T05:00:00Z' }] } }), { status: 200 });
        }
        if (url.includes('/financiero')) return new Response('{}', { status: 503 });
        return new Response(JSON.stringify({ data: {} }), { status: 200 });
    };
    const r = await precalentarEmpresas(['KO'], { pedir, api: 'http://x/api/v2' });
    assert.deepEqual(rutas.sort(), [
        '/calendario?ticker=KO',
        '/cadenas-opciones/KO/vivo?vencimiento=2027-01-15',
        '/cadenas-opciones/KO/vivo?vencimiento=2028-01-21',
        '/financiero?ticker=KO',
        '/mercado/barras?ticker=KO&dias=500',
        '/noticias?ticker=KO&horas=168',
        '/opciones/actividad-inusual?ticker=KO',
        '/recomendaciones?ticker=KO',
        '/volatilidad?ticker=KO',
    ].sort());
    assert.deepEqual(r, { empresas: 1, peticiones: 9, fallas: 1 });
    // Sin velas no se piden cadenas, pero lo demás sí
    const r2 = await precalentarEmpresas(['ZZZ'], { pedir: async () => { throw new Error('sin red'); }, api: 'http://x/api/v2' });
    assert.equal(r2.fallas, r2.peticiones);
});

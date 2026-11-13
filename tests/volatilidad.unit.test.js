// Pruebas del core de volatilidad histórica (quant/volatilidad.js).
// Valores de referencia calculados aparte con numpy (desviación estándar muestral × √252). Correr con: npm run test:unit
import test from 'node:test';
import assert from 'node:assert/strict';
import { volatilidadRealizada, volatilidadParkinson, rendimientosLog } from '../src/api/v1/quant/volatilidad.js';
import * as gamma from '../src/api/v1/quant/gammaScalping.js';

const C = [100, 102, 101, 103, 104, 103, 105, 107, 106, 108, 110, 109, 111, 113, 112, 114, 116, 115, 117, 119, 118];
const REF_HV = 0.2107620396; // numpy: std(ddof=1) de los rendimientos × √252
const REF_PK = 0.2846066144; // numpy: √(media(ln(h/l)²) / (4 ln 2) × 252)
const cerca = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);

test('volatilidad realizada de 20 días coincide con numpy', () => {
    cerca(volatilidadRealizada(C, 20), REF_HV);
});

test('Parkinson con máximos +2% y mínimos −1% coincide con numpy', () => {
    const barras = C.map((c) => ({ h: c * 1.02, l: c * 0.99 }));
    cerca(volatilidadParkinson(barras, 21), REF_PK);
});

test('con pocos datos regresa null; el mínimo se puede ajustar', () => {
    assert.equal(volatilidadRealizada([100, 101], 20), null);
    assert.equal(volatilidadRealizada(C.slice(0, 18), 20, 20), null);   // exige 20 rendimientos y hay 17
    assert.ok(volatilidadRealizada(C.slice(0, 18), 20) > 0);            // por defecto exige el 80% (16)
});

test('salta precios no positivos al calcular rendimientos', () => {
    assert.equal(rendimientosLog([100, 0, 110]).length, 0);
});

test('gammaScalping.js sigue exportando las mismas funciones (no rompe a quien ya las importaba)', () => {
    assert.equal(gamma.volatilidadRealizada, volatilidadRealizada);
    assert.equal(gamma.volatilidadParkinson, volatilidadParkinson);
});
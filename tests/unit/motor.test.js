import test from 'node:test';
import assert from 'node:assert/strict';
import { precioBS } from '../../src/api/v1/quant/valuar.js';

test('Black-Scholes: Call ATM de referencia', () => {
    // S=100, K=100, T=0.25, r=0.05, sigma=0.30 -> El precio debe ser 6.5831
    const precio = precioBS('CALL', 100, 100, 0.25, 0.05, 0.30);
    assert.ok(Math.abs(precio - 6.5831) < 0.01, `Se obtuvo ${precio}`);
});
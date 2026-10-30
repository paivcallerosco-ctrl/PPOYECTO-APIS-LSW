import test from 'node:test';
import assert from 'node:assert/strict';

test('Validación de The Wheel: tipo_operacion inválido da 400', async () => {
    const res = await fetch('http://localhost:3020/api/v1/estrategias/wheel/analizar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tipo_operacion: 'INVALIDA' })
    });
    assert.equal(res.status, 400);
});
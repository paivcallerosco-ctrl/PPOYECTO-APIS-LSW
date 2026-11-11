// Pruebas de la lógica que decide qué posiciones de prueba del Wheel se borran (utils/limpiezaWheel.js).
// Los datos imitan lo que salió en /estrategias/wheel/sincronizar. Correr con: npm run test:unit
import test from 'node:test';
import assert from 'node:assert/strict';
import { elegirPruebasParaBorrar } from '../src/api/v1/utils/limpiezaWheel.js';

const pos = (id, o) => ({ _id: id, ticker: 'AAPL', estado: 'ABIERTA', ...o });

const DATOS = [
    // Put real 330 con orden en Alpaca → nunca se toca
    pos('real', { ciclo_id: 'C_REAL', tipo_operacion: 'CASH_SECURED_PUT', broker: { orden_id: '95f55114' } }),
    // Duplicado del 330 que nunca se mandó → se borra
    pos('dup', { ciclo_id: 'C_DUP', tipo_operacion: 'CASH_SECURED_PUT' }),
    // Ciclo simulado completo: put ASIGNADA + acciones ABIERTA + call ABIERTA → se borra el ciclo entero (3)
    pos('p1', { ciclo_id: 'PRUEBA_FINAL', tipo_operacion: 'CASH_SECURED_PUT', estado: 'ASIGNADA' }),
    pos('a1', { ciclo_id: 'PRUEBA_FINAL', tipo_operacion: 'ACCIONES' }),
    pos('c1', { ciclo_id: 'PRUEBA_FINAL', tipo_operacion: 'COVERED_CALL' }),
    // Acciones viejas sin ciclo → se borran solas
    pos('suelta', { ciclo_id: undefined, tipo_operacion: 'ACCIONES' }),
    // Ciclo ya terminado (EXPIRADA): no aparece en solo_en_api → se conserva
    pos('exp', { ciclo_id: 'C_EXP', tipo_operacion: 'CASH_SECURED_PUT', estado: 'EXPIRADA' }),
    // BORRADOR recién creado (todavía no se manda) → se conserva
    pos('bor', { ciclo_id: 'C_BOR', tipo_operacion: 'CASH_SECURED_PUT', estado: 'BORRADOR' }),
    // ENVIADA sin orden (registro viejo de antes del arreglo del esquema) → se borra
    pos('env', { ciclo_id: 'C_ENV', tipo_operacion: 'CASH_SECURED_PUT', estado: 'ENVIADA' }),
    // Prueba de MSFT
    pos('msft', { ciclo_id: 'C_MSFT', ticker: 'MSFT', tipo_operacion: 'CASH_SECURED_PUT' }),
];

const idsBorrados = (plan) => plan.borrar.flatMap((g) => g.ids).sort();

test('nunca borra un ciclo que tiene orden en Alpaca', () => {
    const plan = elegirPruebasParaBorrar(DATOS);
    assert.ok(!idsBorrados(plan).includes('real'));
    assert.ok(plan.conservar.some((g) => g.ciclo_id === 'C_REAL' && g.motivo.includes('orden')));
});

test('borra las pruebas abiertas sin orden, el ciclo simulado completo y las acciones sueltas', () => {
    const plan = elegirPruebasParaBorrar(DATOS);
    assert.deepEqual(idsBorrados(plan), ['a1', 'c1', 'dup', 'env', 'msft', 'p1', 'suelta']);
    assert.equal(plan.total_posiciones_a_borrar, 7);
});

test('conserva los ciclos terminados y los BORRADOR', () => {
    const plan = elegirPruebasParaBorrar(DATOS);
    const conservados = plan.conservar.map((g) => g.ciclo_id);
    assert.ok(conservados.includes('C_EXP'));
    assert.ok(conservados.includes('C_BOR'));
});

test('respeta --excluir y --ticker', () => {
    const excluido = elegirPruebasParaBorrar(DATOS, { excluir: ['C_MSFT'] });
    assert.ok(!idsBorrados(excluido).includes('msft'));
    const soloMsft = elegirPruebasParaBorrar(DATOS, { ticker: 'msft' });
    assert.deepEqual(idsBorrados(soloMsft), ['msft']);
});

test('aunque un ciclo de prueba tenga UNA posición con orden, se conserva completo', () => {
    const mezcla = [
        pos('x1', { ciclo_id: 'MEZCLA', tipo_operacion: 'CASH_SECURED_PUT', estado: 'ASIGNADA', broker: { orden_id: 'abc' } }),
        pos('x2', { ciclo_id: 'MEZCLA', tipo_operacion: 'ACCIONES' }),
    ];
    assert.equal(elegirPruebasParaBorrar(mezcla).borrar.length, 0);
});
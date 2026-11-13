// Prueba de concurrencia de POST /estrategias/gamma-scalping/:id/ajustar (gammaScalping.service.js → ajustar).
// Simula dos ajustes que llegan al mismo tiempo sobre la misma posición. La "base de datos" es un objeto en memoria
// y findOneAndUpdate se comporta como el de MongoDB (atómico: aplica solo si el filtro coincide).
// No usa MongoDB ni Alpaca (el precio va en el body). Correr con: npm run test:unit
import test from 'node:test';
import assert from 'node:assert/strict';
import GammaScalping from '../src/api/v1/models/GammaScalping.js';
import { ajustar } from '../src/api/v1/services/gammaScalping.service.js';

const ID = '6af33c2ff9f2bf7755f1b111';
const enDias = (d) => new Date(Date.now() + d * 864e5);

// Straddle 100 abierto, 1 contrato, sin acciones de cobertura
const base = () => ({
    _id: ID,
    ticker: 'AAPL',
    estructura: 'STRADDLE',
    piernas: [
        { accion: 'COMPRA', tipo: 'CALL', strike: 100, cantidad: 1, prima: 4, iv: 0.3, fecha_vencimiento: enDias(30) },
        { accion: 'COMPRA', tipo: 'PUT', strike: 100, cantidad: 1, prima: 4, iv: 0.3, fecha_vencimiento: enDias(30) },
    ],
    fecha_vencimiento: enDias(30),
    cantidad_contratos: 1,
    accion_inicial: 'COMPRA',
    mercado: { precio_subyacente: 100, tasa_libre_riesgo: 0.05, volatilidad: 0.3 },
    estado: 'ABIERTA',
    apertura: { fecha: enDias(-1), precio_subyacente: 100, prima_neta: 8 },
    posicion_acciones: 0,
    caja_acciones: 0,
    costos_acumulados: 0,
    ajustes: [],
});

// "Base de datos" en memoria
let bd;
const prepararBD = () => {
    bd = base();
    // Cada lectura entrega una COPIA (como dos peticiones que leen el mismo documento)
    GammaScalping.findById = async () => new GammaScalping(structuredClone(bd));
    // Atómico: aplica $set y $push solo si coincide el filtro; si no, null
    GammaScalping.findOneAndUpdate = async (filtro, cambio) => {
        const coincide = bd.estado === filtro.estado
            && bd.posicion_acciones === filtro.posicion_acciones
            && bd.ajustes.length === filtro.ajustes.$size;
        if (!coincide) return null;
        Object.assign(bd, cambio.$set);
        bd.ajustes.push(cambio.$push.ajustes);
        return new GammaScalping(structuredClone(bd));
    };
};

test('un ajuste normal se guarda: acciones, caja, costos y la entrada del historial', async () => {
    prepararBD();
    const r = await ajustar(ID, { precio_subyacente: 101, accion: 'VENTA', cantidad_acciones: 10 });

    assert.equal(r.rebalanceado, true);
    assert.equal(bd.posicion_acciones, -10);
    assert.equal(bd.caja_acciones, 1010);
    assert.equal(bd.costos_acumulados, 0.05);
    assert.equal(bd.ajustes.length, 1);
    assert.equal(r.posicion.posicion_acciones, -10);
});

test('dos ajustes al mismo tiempo: uno se guarda y el otro da 409 (no se pierde ni se duplica nada)', async () => {
    prepararBD();
    const resultados = await Promise.allSettled([
        ajustar(ID, { precio_subyacente: 101, accion: 'VENTA', cantidad_acciones: 10 }),
        ajustar(ID, { precio_subyacente: 101, accion: 'VENTA', cantidad_acciones: 10 }),
    ]);

    const ok = resultados.filter((x) => x.status === 'fulfilled');
    const fallo = resultados.filter((x) => x.status === 'rejected');
    assert.equal(ok.length, 1);
    assert.equal(fallo.length, 1);
    assert.equal(fallo[0].reason.output.statusCode, 409);
    // La base quedó consistente: un solo ajuste y las acciones de ese único ajuste
    assert.equal(bd.ajustes.length, 1);
    assert.equal(bd.posicion_acciones, -10);
    assert.equal(bd.ajustes[0].acciones_totales, bd.posicion_acciones);
});

test('después del 409, reintentar funciona y parte del valor ya guardado', async () => {
    prepararBD();
    await Promise.allSettled([
        ajustar(ID, { precio_subyacente: 101, accion: 'VENTA', cantidad_acciones: 10 }),
        ajustar(ID, { precio_subyacente: 101, accion: 'VENTA', cantidad_acciones: 10 }),
    ]);
    await ajustar(ID, { precio_subyacente: 101, accion: 'VENTA', cantidad_acciones: 10 });

    assert.equal(bd.ajustes.length, 2);
    assert.equal(bd.posicion_acciones, -20);
    assert.equal(bd.ajustes[1].acciones_totales, -20);
});
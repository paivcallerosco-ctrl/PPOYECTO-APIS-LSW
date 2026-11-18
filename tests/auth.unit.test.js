// Pruebas de la Fase 7 sin servidor: login con bcrypt + JWT, reglas de qué rutas piden token y la elección de broker
// por cabecera (x-broker / x-mode). No usan Supabase, MongoDB ni Alpaca. Correr con: npm run test:unit
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import config from '../src/config/config.js';
import UsuarioMongo from '../src/api/v2/models/usuario.js';
import * as auth from '../src/api/v2/services/auth.service.js';
import { esLibre } from '../src/middlewares/auth.middleware.js';
import { getBroker, getBrokerDeOrden, nombreParaGuardar } from '../src/api/v2/services/brokers/index.js';
import * as alpaca from '../src/api/v2/services/brokers/alpaca.adapter.js';
import * as webull from '../src/api/v2/services/brokers/webull.adapter.js';
import * as ibkr from '../src/api/v2/services/brokers/ibkr.adapter.js';
import { conContexto } from '../src/middlewares/contexto.middleware.js';

const HASH = bcrypt.hashSync('secreto1', 4);

beforeEach(() => {
    config.JWT_SECRET = 'secreto-de-prueba';
    config.JWT_EXPIRA = '8h';
    UsuarioMongo.findOne = () => ({
        lean: async () => ({ _id: 'u-mongo-1', nombre: 'Luis', email: 'luis@mail.com', password: HASH }),
    });
});

test('login correcto (x-database: mongo) → token JWT con el usuario, que verificar() acepta', async () => {
    const r = await auth.login({ email: ' Luis@Mail.com ', password: 'secreto1' }, 'mongo');
    assert.equal(r.tipo, 'Bearer');
    assert.equal(r.usuario.email, 'luis@mail.com');
    assert.ok(!('hash' in r.usuario) && !('password' in r.usuario), 'nunca regresa el hash');
    const datos = auth.verificar(r.token);
    assert.equal(datos.sub, 'u-mongo-1');
    assert.equal(datos.db, 'mongo');
});

test('password incorrecto o email inexistente → 401 con el MISMO mensaje', async () => {
    await assert.rejects(auth.login({ email: 'luis@mail.com', password: 'otra' }, 'mongo'),
        (e) => e.output.statusCode === 401 && e.message === 'Email o password incorrectos.');
    UsuarioMongo.findOne = () => ({ lean: async () => null });
    await assert.rejects(auth.login({ email: 'nadie@mail.com', password: 'secreto1' }, 'mongo'),
        (e) => e.output.statusCode === 401 && e.message === 'Email o password incorrectos.');
});

test('sin JWT_SECRET → 503 (las rutas protegidas nunca quedan abiertas por un olvido)', async () => {
    config.JWT_SECRET = undefined;
    await assert.rejects(auth.login({ email: 'luis@mail.com', password: 'secreto1' }, 'mongo'), (e) => e.output.statusCode === 503);
    assert.throws(() => auth.verificar('x'), (e) => e.output.statusCode === 503);
});

test('token vencido, con otro secreto o con algoritmo "none" → 401', () => {
    const vencido = jwt.sign({ sub: 'u' }, 'secreto-de-prueba', { expiresIn: -1 });
    assert.throws(() => auth.verificar(vencido), (e) => e.output.statusCode === 401 && /venció/.test(e.message));
    assert.throws(() => auth.verificar(jwt.sign({ sub: 'u' }, 'otro')), (e) => e.output.statusCode === 401);
    const sinFirma = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${Buffer.from('{"sub":"u"}').toString('base64url')}.`;
    assert.throws(() => auth.verificar(sinFirma), (e) => e.output.statusCode === 401);
});

test('qué rutas piden token: las que mandan órdenes o cambian datos sí; cálculo y lectura no', () => {
    // Piden token
    for (const [m, r] of [['POST', '/estrategias/wheel'], ['POST', '/estrategias/wheel/abc/ejecutar'], ['PUT', '/estrategias/wheel/abc/avanzar'],
        ['DELETE', '/estrategias/wheel/abc'], ['POST', '/estrategias/pmcc/abc/rolar'], ['POST', '/coberturas/abc/ejecutar'],
        ['POST', '/protective-put'], ['POST', '/usuarios'], ['POST', '/estrategias/wheel/detectar'], ['PUT', '/estrategias/ratio-spread/abc']]) {
        assert.equal(esLibre(m, r), false, `${m} ${r} debería pedir token`);
    }
    // Libres
    for (const [m, r] of [['GET', '/estrategias/wheel'], ['GET', '/account'], ['POST', '/auth'], ['POST', '/estrategias/wheel/analizar'],
        ['POST', '/protective-put/analizar'], ['POST', '/estrategias/pmcc/optimizar'], ['POST', '/estrategias/ratio-spread/sugerir'],
        ['POST', '/quant/valuar'], ['POST', '/quant/iv'], ['POST', '/payoff-matrix'], ['POST', '/recommend-option-symbol']]) {
        assert.equal(esLibre(m, r), true, `${m} ${r} debería ser libre`);
    }
});

test('getBroker: sin cabecera → Alpaca; x-broker: webull → Webull; x-broker: ibkr → IBKR; x-mode: offline → 409 al llamar al broker', async () => {
    assert.equal(getBroker('alpaca'), alpaca);
    conContexto({ broker: 'webull' }, () => assert.equal(getBroker('alpaca'), webull));
    conContexto({ broker: 'ibkr' }, () => assert.equal(getBroker('alpaca'), ibkr));
    await conContexto({ mode: 'offline' }, async () => {
        const b = getBroker();
        await assert.rejects(b.obtenerSpot(['AAPL']), (e) => e.output.statusCode === 409 && /offline/.test(e.message));
    });
    assert.throws(() => getBroker('tdameritrade'), (e) => e.output.statusCode === 400);
});

test('getBrokerDeOrden: la orden ya mandada va al broker guardado, aunque no venga x-broker; si la cabecera pide otro → 409', async () => {
    assert.equal(getBrokerDeOrden('IBKR'), ibkr, 'sin cabecera: el guardado');
    assert.equal(getBrokerDeOrden('ALPACA'), alpaca);
    assert.equal(getBrokerDeOrden(undefined), alpaca, 'posición vieja sin nombre: como antes');
    conContexto({ broker: 'ibkr' }, () => assert.equal(getBrokerDeOrden('IBKR'), ibkr));
    conContexto({ broker: 'alpaca' }, () => assert.throws(() => getBrokerDeOrden('IBKR'), (e) => e.output.statusCode === 409 && /x-broker: ibkr/.test(e.message)));
    assert.throws(() => getBrokerDeOrden('ROBINHOOD'), (e) => e.output.statusCode === 400);
    await conContexto({ mode: 'offline' }, async () => {
        await assert.rejects(getBrokerDeOrden('IBKR').consultarOrden('1'), (e) => e.output.statusCode === 409 && /offline/.test(e.message));
    });
});

test('nombreParaGuardar: lo que se guarda en broker.nombre al mandar una orden', () => {
    assert.equal(nombreParaGuardar('alpaca'), 'ALPACA');
    conContexto({ broker: 'ibkr' }, () => assert.equal(nombreParaGuardar('alpaca'), 'IBKR'));
    conContexto({ broker: 'webull' }, () => assert.equal(nombreParaGuardar('alpaca'), 'WEBULL'));
});

test('Webull: sin llaves → 503 (las pruebas con llaves están en webullAdapter.unit.test.js)', async () => {
    config.WEBULL_APP_KEY = '';
    config.WEBULL_APP_SECRET = '';
    await assert.rejects(webull.obtenerCadena('AAPL'), (e) => e.output.statusCode === 503);
});

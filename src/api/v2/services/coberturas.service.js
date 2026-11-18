// =====================================================================================================
// ARCHIVO: services/coberturas.service.js  →  PROTECTIVE PUT Y COLLAR (SEGUROS PARA ACCIONES QUE YA TIENES)
// FLUJO: analizar (no guarda) → crear (BORRADOR) → ejecutar (orden LÍMITE, sin duplicar) → seguimiento.
// EN CORTO: Protective put = compras un put (seguro contra caídas).
//           Collar = compras el put + vendes una call arriba (la call paga el seguro, pero pones techo a la ganancia).
// =====================================================================================================
// Coberturas sobre acciones que ya tienes en la cuenta:
//   - PROTECTIVE_PUT: compras un put → si la acción cae abajo del strike, el put compensa la caída (un seguro).
//   - COLLAR: compras el put y vendes una call más arriba → la call paga (todo o parte) del seguro, a cambio de
//     renunciar a la ganancia arriba del strike de la call.
//
// Antes POST /protective-put y /collar-spread mandaban una orden a MERCADO a Alpaca en cuanto se llamaban, sin
// guardar nada, sin protección contra órdenes dobles y aceptando cantidades que no son múltiplo de 100 (150 acciones
// = 1.5 contratos, que Alpaca rechaza). Ahora el flujo es igual al de las estrategias:
//   analizar (no guarda) → crear (BORRADOR) → ejecutar (orden límite, sin duplicar) → seguimiento.
import boom from '@hapi/boom';
import Cobertura from '../models/Cobertura.js';
import { etiquetaBroker, getBroker, getBrokerDeOrden, nombreParaGuardar } from './brokers/index.js';
import { construirOCC } from '../utils/occ.js';
import { validarObjectId } from './referencias.service.js';
import { apartar, liberar, enviarSinDuplicar } from './ordenSegura.service.js';

const TIPOS = { PROTECTIVE_PUT: 'Protective Put', COLLAR: 'Collar' };
// ACCIONES_POR_CONTRATO = 100: estándar de la OCC, 1 contrato de opciones cubre 100 acciones.
// ESTADO_POR_ORDEN: traduce el estado del broker al nuestro (filled → ABIERTA; cancelada/vencida/rechazada → CANCELADA).
const ACCIONES_POR_CONTRATO = 100;
const ESTADO_POR_ORDEN = { filled: 'ABIERTA', canceled: 'CANCELADA', expired: 'CANCELADA', rejected: 'CANCELADA' };

// r2 = redondea a 2 decimales (centavos); r4 = a 4 decimales (primas por acción).
const r2 = (x) => Number(Number(x).toFixed(2));
const r4 = (x) => Number(Number(x).toFixed(4));
const presente = (v) => v !== undefined && v !== null && v !== '';
const fechaISO = (d) => new Date(d).toISOString().slice(0, 10);

// ---------- Validación del cuerpo ----------

// leerCuerpo: valida ticker, cantidad (múltiplo de 100 porque no existen medios contratos), vencimiento y strikes.
const leerCuerpo = (body = {}, tipo) => {
    const ticker = String(body.ticker ?? '').trim().toUpperCase();
    if (!/^[A-Z][A-Z.]{0,5}$/.test(ticker)) throw boom.badRequest('ticker es obligatorio (por ejemplo AAPL).');

    const cantidad = Number(body.cantidad_acciones);
    if (!Number.isInteger(cantidad) || cantidad < ACCIONES_POR_CONTRATO || cantidad % ACCIONES_POR_CONTRATO !== 0) {
        throw boom.badRequest(
            'cantidad_acciones debe ser un múltiplo de 100 (1 contrato de opciones cubre 100 acciones): 100, 200, 300…'
        );
    }

    const texto = String(body.vencimiento ?? body.fecha_vencimiento ?? '').trim();
    const venc = new Date(`${texto.slice(0, 10)}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}/.test(texto) || Number.isNaN(venc.getTime())) {
        throw boom.badRequest('vencimiento es obligatorio con formato YYYY-MM-DD.');
    }
    if (venc.getTime() <= Date.now()) throw boom.badRequest('vencimiento debe ser una fecha futura.');

    const strikePut = Number(body.strike_put);
    if (!(strikePut > 0)) throw boom.badRequest('strike_put debe ser un número mayor a 0.');

    let strikeCall = null;
    if (tipo === 'COLLAR') {
        strikeCall = Number(body.strike_call);
        if (!(strikeCall > 0)) throw boom.badRequest('strike_call es obligatorio en un collar y debe ser mayor a 0.');
        if (!(strikeCall > strikePut)) throw boom.badRequest('strike_call debe ser mayor que strike_put.');
    }

    let precioCompra = null;
    if (presente(body.precio_compra)) {
        precioCompra = Number(body.precio_compra);
        if (!(precioCompra > 0)) throw boom.badRequest('precio_compra debe ser mayor a 0.');
    }

    return { ticker, cantidad, contratos: cantidad / ACCIONES_POR_CONTRATO, venc, strikePut, strikeCall, precioCompra };
};

// ---------- Cotizaciones ----------

// Contrato de la cadena con bid/ask válidos. 404 si no existe; 422 si existe pero no tiene precio.
// cotizar: busca el contrato exacto por su símbolo OCC y regresa bid, ask y mid = (bid + ask) / 2.
const cotizar = (snapshots, ticker, venc, tipo, strike) => {
    const occ = construirOCC({ ticker, fecha_vencimiento: venc, tipo, strike });
    const snap = snapshots[occ];
    if (!snap) {
        throw boom.notFound(
            `No existe el ${tipo} ${strike} con vencimiento ${fechaISO(venc)} en la cadena de ${ticker}. `
            + 'Revisa que la fecha sea un vencimiento real (normalmente el tercer viernes del mes).'
        );
    }
    const bid = Number(snap.latestQuote?.bp);
    const ask = Number(snap.latestQuote?.ap);
    if (!(bid > 0) || !(ask >= bid)) {
        throw boom.badData(`El ${tipo} ${strike} no tiene cotización ahora (¿mercado cerrado?): bid ${snap.latestQuote?.bp ?? '-'}, ask ${snap.latestQuote?.ap ?? '-'}.`);
    }
    return {
        occ,
        bid,
        ask,
        mid: (bid + ask) / 2,
        delta: Number.isFinite(Number(snap.greeks?.delta)) ? r4(snap.greeks.delta) : null,
        iv: Number.isFinite(Number(snap.impliedVolatility)) ? r4(snap.impliedVolatility) : null,
    };
};

// cotizarTodo: precio de la acción + cotización del put (y de la call si es collar).
const cotizarTodo = async (broker, { ticker, venc, strikePut, strikeCall }) => {
    const spots = await broker.obtenerSpot([ticker]);
    const spot = Number(spots?.[ticker]);
    if (!(spot > 0)) throw boom.badGateway(`No se pudo obtener el precio actual de ${ticker}.`);

    const crudo = await broker.obtenerCadena(ticker, {
        vencimiento: fechaISO(venc),
        strike_gte: strikePut,
        strike_lte: strikeCall ?? strikePut,
    });
    const snapshots = crudo?.snapshots ?? {};
    const put = cotizar(snapshots, ticker, venc, 'PUT', strikePut);
    const call = strikeCall ? cotizar(snapshots, ticker, venc, 'CALL', strikeCall) : null;
    return { spot, put, call };
};

// ---------- Análisis ----------

// armarAnalisis — FÓRMULAS (por acción, luego × cantidad de acciones):
//   costo neto     = prima del put − prima de la call (collar). Negativo = te queda crédito.
//   pérdida máxima = (precio de compra − strike del put + costo) × acciones    → lo más que pierdes si la acción se desploma.
//   ganancia máx.  = (strike de la call − precio de compra − costo) × acciones → solo en collar (arriba de la call ya no ganas).
// EJEMPLO: compraste a $100, put 95 a $2, 100 acciones → pérdida máx = (100 − 95 + 2) × 100 = $700.
//   Collar con call 110 a $1.50 → costo 0.50 → pérdida máx (100 − 95 + 0.5) × 100 = $550; ganancia máx (110 − 100 − 0.5) × 100 = $950.
const armarAnalisis = (tipo, datos, { spot, put, call }) => {
    const { ticker, cantidad, contratos, venc, strikePut, strikeCall } = datos;
    const compra = datos.precioCompra ?? spot;
    const costo = put.mid - (call ? call.mid : 0); // por acción; negativo = el collar te deja crédito

    const perdidaMax = (compra - strikePut + costo) * cantidad;
    const gananciaMax = tipo === 'COLLAR' ? (strikeCall - compra - costo) * cantidad : null;

    const avisos = [];
    if (strikePut >= spot) avisos.push(`El put ${strikePut} está dentro del dinero (la acción vale ${spot}): protege más, pero es caro.`);
    if (call && strikeCall <= spot) avisos.push(`La call ${strikeCall} está dentro del dinero: es muy probable que te ejerzan y vendas las acciones.`);
    if (!presente(datos.precioCompra)) avisos.push('No mandaste precio_compra: se usó el precio de hoy como tu precio de compra.');

    return {
        ticker,
        tipo,
        cantidad_acciones: cantidad,
        contratos,
        fecha_vencimiento: fechaISO(venc),
        precio_subyacente: spot,
        precio_compra: compra,
        piernas: [
            { accion: 'COMPRA', tipo: 'PUT', strike: strikePut, simbolo_occ: put.occ, bid: put.bid, ask: put.ask, prima: r4(put.mid), delta: put.delta, iv: put.iv },
            ...(call ? [{ accion: 'VENTA', tipo: 'CALL', strike: strikeCall, simbolo_occ: call.occ, bid: call.bid, ask: call.ask, prima: r4(call.mid), delta: call.delta, iv: call.iv }] : []),
        ],
        analisis: {
            costo_neto_por_accion: r4(costo),
            costo_neto_total: r2(costo * cantidad),
            piso: strikePut,
            techo: tipo === 'COLLAR' ? strikeCall : null,
            perdida_maxima: r2(Math.max(perdidaMax, 0)),
            ganancia_maxima: gananciaMax === null ? null : r2(gananciaMax),
            breakeven: r2(compra + costo),
            // caída hasta el piso % = (precio hoy − strike del put) / precio hoy × 100 (cuánto tiene que caer antes de que el seguro actúe).
            // costo % = costo / precio × 100 (cuánto cuesta el seguro respecto al precio).
            caida_hasta_piso_pct: r2(((spot - strikePut) / spot) * 100),
            costo_pct: r2((costo / spot) * 100),
        },
        explicacion: tipo === 'COLLAR'
            ? `Collar: compras el put ${strikePut} (seguro contra caídas) y vendes la call ${strikeCall} para pagarlo. `
                + `Pase lo que pase al ${fechaISO(venc)}, tu resultado queda entre −$${r2(Math.max(perdidaMax, 0))} y +$${r2(gananciaMax)}.`
            : `Protective Put: compras el put ${strikePut}: si ${ticker} cae abajo de ${strikePut}, el put compensa la caída. `
                + `Lo más que puedes perder hasta el ${fechaISO(venc)} es $${r2(Math.max(perdidaMax, 0))}; la ganancia no tiene tope.`,
        avisos,
    };
};

const validarTipo = (tipo) => {
    if (!TIPOS[tipo]) throw boom.badRequest('tipo de cobertura inválido: PROTECTIVE_PUT o COLLAR.');
};

// 1. ANALIZAR (no guarda ni manda nada)
export const analizar = async (body, tipo) => {
    validarTipo(tipo);
    const datos = leerCuerpo(body, tipo);
    const cot = await cotizarTodo(getBroker('alpaca'), datos);
    return armarAnalisis(tipo, datos, cot);
};

// 2. CREAR (guarda en BORRADOR con su análisis; no manda nada a Alpaca)
export const crear = async (body, tipo) => {
    const a = await analizar(body, tipo);
    const doc = new Cobertura({
        ticker: a.ticker,
        tipo,
        cantidad_acciones: a.cantidad_acciones,
        contratos: a.contratos,
        fecha_vencimiento: new Date(`${a.fecha_vencimiento}T00:00:00Z`),
        precio_subyacente: a.precio_subyacente,
        precio_compra: a.precio_compra,
        piernas: a.piernas,
        analisis: a.analisis,
        usuario_id: presente(body?.usuario_id) ? String(body.usuario_id) : undefined,
    });
    await doc.save();
    return { cobertura: doc, explicacion: a.explicacion, avisos: a.avisos };
};

const cargar = async (id) => {
    validarObjectId(id);
    const doc = await Cobertura.findById(id);
    if (!doc) throw boom.notFound('Cobertura no encontrada.');
    return doc;
};

// 3. LISTAR / OBTENER / ELIMINAR
// listar: 50 por página por defecto, máximo 200.
export const listar = async (query = {}) => {
    const filtro = {};
    if (presente(query.ticker)) filtro.ticker = String(query.ticker).trim().toUpperCase();
    if (presente(query.tipo)) filtro.tipo = String(query.tipo).trim().toUpperCase();
    if (presente(query.estado)) filtro.estado = String(query.estado).trim().toUpperCase();
    const limite = Math.min(Math.max(Number.parseInt(query.limite, 10) || 50, 1), 200);
    const pagina = Math.max(Number.parseInt(query.pagina, 10) || 1, 1);
    const [total, items] = await Promise.all([
        Cobertura.countDocuments(filtro),
        Cobertura.find(filtro).sort({ createdAt: -1 }).skip((pagina - 1) * limite).limit(limite),
    ]);
    return { total, pagina, limite, items };
};

export const obtener = (id) => cargar(id);

export const eliminar = async (id) => {
    const doc = await cargar(id);
    if (!['BORRADOR', 'CANCELADA'].includes(doc.estado)) {
        throw boom.conflict(`Solo se puede borrar una cobertura en BORRADOR o CANCELADA (estado: ${doc.estado}).`);
    }
    await doc.deleteOne();
    return doc;
};

// Precio límite: número, "MID" (por defecto) o "ASK" (se llena casi seguro). Por acción.
// Protective put: lo que pagas por el put. Collar: put − call (positivo = débito, negativo = crédito, como Alpaca).
// resolverLimite: precio límite de la orden.
//   número → ese; "MID" (por defecto) → put.mid − call.mid; "ASK" → put.ask − call.bid (se llena casi seguro, pero pagas más).
const resolverLimite = (doc, body, put, call) => {
    const pedido = body?.precio_limite;
    if (presente(pedido) && Number.isFinite(Number(pedido))) {
        const n = Number(pedido);
        if (doc.tipo === 'PROTECTIVE_PUT' && !(n > 0)) throw boom.badRequest('precio_limite debe ser mayor a 0.');
        return { limite: r2(n), origen: 'PRECIO_LIMITE' };
    }
    const modo = presente(pedido) ? String(pedido).trim().toUpperCase() : 'MID';
    if (!['MID', 'ASK'].includes(modo)) throw boom.badRequest('precio_limite debe ser un número, "MID" o "ASK".');
    const limite = modo === 'ASK'
        ? put.ask - (call ? call.bid : 0)
        : put.mid - (call ? call.mid : 0);
    return { limite: r2(limite), origen: `${modo} de ${etiquetaBroker()}` };
};

// 4. EJECUTAR (orden LÍMITE en Alpaca; nunca dos órdenes por la misma cobertura)
// body opcional: { precio_limite: número | "MID" | "ASK" }
export const ejecutar = async (id, body = {}) => {
    const doc = await cargar(id);
    if (doc.estado !== 'BORRADOR' || doc.broker?.orden_id) {
        throw boom.conflict(`Solo se puede ejecutar una cobertura en BORRADOR sin orden (estado: ${doc.estado}).`);
    }

    const broker = getBroker('alpaca');
    const pierna = (tipo) => doc.piernas.find((p) => p.tipo === tipo);
    const datos = {
        ticker: doc.ticker,
        venc: doc.fecha_vencimiento,
        strikePut: pierna('PUT').strike,
        strikeCall: pierna('CALL')?.strike ?? null,
    };
    if (new Date(doc.fecha_vencimiento).getTime() <= Date.now()) throw boom.conflict('La cobertura ya venció: crea una nueva.');

    // Precios de AHORA (pudieron cambiar desde que se guardó el borrador)
    const { put, call } = await cotizarTodo(broker, datos);
    const { limite, origen } = resolverLimite(doc, body, put, call);

    // Las coberturas son SOBRE acciones que ya tienes: sin ellas el put sería especulación y la call quedaría descubierta
    // Revisa en el broker que SÍ tengas las acciones: sin ellas el put sería especulación y la call quedaría descubierta.
    const posiciones = await broker.obtenerPosiciones();
    const enAlpaca = (posiciones ?? []).find((p) => String(p.symbol).toUpperCase() === doc.ticker && p.asset_class === 'us_equity');
    const tiene = enAlpaca && String(enAlpaca.side).toLowerCase() !== 'short' ? Number(enAlpaca.qty) : 0;
    if (!(tiene >= doc.cantidad_acciones)) {
        throw boom.badData(`Para cubrir ${doc.cantidad_acciones} acciones de ${doc.ticker} necesitas tenerlas en ${etiquetaBroker()} y tienes ${tiene}.`);
    }

    // ¿Alcanza el dinero para pagar la cobertura? (si es crédito no hace falta)
    if (limite > 0) {
        const cuenta = await broker.obtenerCuenta();
        const disponible = Number(cuenta?.options_buying_power ?? cuenta?.buying_power);
        // dinero requerido = precio límite × 100 × contratos (solo si es débito).
        const requerido = limite * ACCIONES_POR_CONTRATO * doc.contratos;
        if (Number.isFinite(disponible) && requerido > disponible) {
            throw boom.badData(`No alcanza el poder de compra: la cobertura cuesta ~$${r2(requerido)} y tienes $${r2(disponible)}.`);
        }
    }

    // client_order_id único por cobertura: el broker rechaza un segundo envío con el mismo id (no hay órdenes dobles).
    const clientOrderId = `cobertura-${doc._id}-abrir`;
    const orden = doc.tipo === 'PROTECTIVE_PUT'
        ? {
            symbol: put.occ,
            qty: String(doc.contratos),
            side: 'buy',
            type: 'limit',
            limit_price: limite.toFixed(2),
            time_in_force: 'day',
            position_intent: 'buy_to_open',
            client_order_id: clientOrderId,
        }
        : {
            order_class: 'mleg',
            qty: String(doc.contratos),
            type: 'limit',
            limit_price: limite.toFixed(2), // positivo = débito, negativo = crédito
            time_in_force: 'day',
            client_order_id: clientOrderId,
            legs: [
                { symbol: put.occ, ratio_qty: '1', side: 'buy', position_intent: 'buy_to_open' },
                { symbol: call.occ, ratio_qty: '1', side: 'sell', position_intent: 'sell_to_open' },
            ],
        };

    // Candado: si llegan dos peticiones al mismo tiempo, solo una manda la orden; la otra recibe 409
    await apartar(Cobertura, doc, { 'broker.orden_id': { $in: [null] } }, `/coberturas/${doc._id}/seguimiento`);
    try {
        const resp = await enviarSinDuplicar(broker, orden);
        doc.estado = 'ENVIADA';
        doc.broker = {
            nombre: nombreParaGuardar('alpaca'), // /seguimiento usa este broker
            orden_id: resp.id,
            client_order_id: clientOrderId,
            estado_orden: String(resp.status ?? '').toUpperCase(),
            precio_limite: limite,
            enviada_en: new Date(),
        };
        await doc.save();
        return {
            mensaje: `Orden de la cobertura enviada a ${etiquetaBroker()}. Consulta el seguimiento hasta que se llene.`,
            estado: doc.estado,
            orden_id: resp.id,
            client_order_id: clientOrderId,
            precio_limite: limite,
            origen_precio: origen,
            alpaca: resp,
        };
    } finally {
        await liberar(Cobertura, doc._id);
    }
};

// 5. SEGUIMIENTO (ENVIADA → ABIERTA si se llenó; CANCELADA si no)
// seguimiento: pregunta al broker. Si se canceló con una parte llenada, la cobertura queda solo por lo llenado (llenado × 100 acciones).
export const seguimiento = async (id) => {
    const doc = await cargar(id);
    if (!doc.broker?.orden_id) throw boom.badRequest('Esta cobertura no tiene una orden enviada.');

    if (doc.estado !== 'ENVIADA') {
        return {
            estado: doc.estado,
            orden: {
                id: doc.broker.orden_id,
                estado_orden: doc.broker.estado_orden ?? null,
                precio_ejecucion: doc.broker.precio_ejecucion ?? null,
            },
            desde_cache: true,
        };
    }

    const orden = await getBrokerDeOrden(doc.broker?.nombre).consultarOrden(doc.broker.orden_id);
    const estadoAlpaca = String(orden?.status ?? '').toLowerCase();
    const llenado = Number(orden?.filled_qty ?? 0);
    let nuevo = ESTADO_POR_ORDEN[estadoAlpaca] ?? doc.estado;
    // Cancelada con una parte llenada: queda abierta solo por los contratos llenados
    if (nuevo === 'CANCELADA' && llenado > 0) {
        nuevo = 'ABIERTA';
        doc.contratos = llenado;
        doc.cantidad_acciones = llenado * ACCIONES_POR_CONTRATO;
    }
    doc.estado = nuevo;
    doc.broker.estado_orden = estadoAlpaca.toUpperCase();
    doc.broker.actualizada_en = new Date();
    const precio = Number(orden?.filled_avg_price);
    if (nuevo === 'ABIERTA' && Number.isFinite(precio)) doc.broker.precio_ejecucion = precio;
    if (nuevo === 'CANCELADA') doc.fecha_cierre = new Date();
    await doc.save();

    return { estado: doc.estado, orden_alpaca: orden };
};

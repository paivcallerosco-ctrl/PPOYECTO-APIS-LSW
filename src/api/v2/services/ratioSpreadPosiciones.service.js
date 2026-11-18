// =====================================================================================================
// ARCHIVO: services/ratioSpreadPosiciones.service.js  →  POSICIONES GUARDADAS DE RATIO SPREAD / BACKSPREAD (MONGO)
// QUÉ HACE: CRUD de posiciones y de sus piernas; CADA cambio vuelve a correr el motor (quant/multipierna.js) para que
//   el análisis guardado (P/L, breakevens, griegas) siempre corresponda a las patas actuales.
// REGLA: solo una posición en BORRADOR se edita o se borra (si ya se mandó al broker → 409).
// ESTADOS: BORRADOR → ENVIADA → ABIERTA → CERRADA / EXPIRADA / CANCELADA.
// =====================================================================================================
import boom from '@hapi/boom';
import RatioSpread from '../models/ratioSpread.js';
import { analizarPosicion, construirPiernasRatio, validarPiernas } from '../quant/multipierna.js';
import { conMotor, redondear, formatearAnalisis, formatearPiernas } from './multipierna.service.js';
import { aplicarPrimas, esObjeto } from './ratioSpread.service.js';
import { validarReferencias, validarObjectId } from './referencias.service.js';
import { leerOCC } from '../utils/occ.js';

const VARIANTES = ['RATIO', 'BACKSPREAD'];
const ESTADOS = ['BORRADOR', 'ENVIADA', 'ABIERTA', 'CERRADA', 'EXPIRADA', 'CANCELADA'];
// CAMPOS_*: listas blancas de lo que se acepta en cada parte (posición, pierna, mercado).
const CAMPOS_PUT = ['ticker', 'variante', 'tipo', 'k1', 'k2', 'ratio', 'mercado', 'primas', 'simbolos_occ', 'cadena_id', 'estrategia_id', 'usuario_id'];
const CAMPOS_PIERNA = ['accion', 'tipo', 'strike', 'cantidad', 'prima', 'fecha_vencimiento', 'iv', 'simbolo_occ'];
const CAMPOS_MERCADO = ['precio_subyacente', 'T', 'fecha_vencimiento', 'tasa_libre_riesgo', 'volatilidad', 'dividendos'];

const presente = (v) => v !== undefined && v !== null && v !== '';
const plano = (doc) => (doc && typeof doc.toObject === 'function' ? doc.toObject() : doc);

// Ejecuta una operación con Mongo y traduce los errores (los de boom pasan igual)
// db: corre una operación de Mongo; errores de boom pasan igual; ValidationError o CastError (dato mal formado) → 400; lo demás → 500.
const db = async (fn) => {
    try {
        return await fn();
    } catch (error) {
        if (error.isBoom) throw error;
        if (error.name === 'ValidationError' || error.name === 'CastError') throw boom.badRequest(error.message);
        throw boom.internal(error);
    }
};

// ---------- Carga y reglas de estado ----------

const cargar = async (id) => {
    validarObjectId(id);
    const doc = await RatioSpread.findById(id);
    if (!doc) throw boom.notFound('No se encontró la posición de Ratio Spread / Backspread requerida.');
    return doc;
};

// Solo una posición en BORRADOR se edita o se borra; si no → 409
const exigirBorrador = (doc, accion) => {
    if (doc.estado !== 'BORRADOR') {
        throw boom.conflict(`Solo se puede ${accion} una posición en BORRADOR (estado actual: ${doc.estado}).`);
    }
};

// ---------- Puente documento ⇄ motor ----------

// "Puente" entre lo guardado en Mongo y lo que espera el motor (nombres de campos y fechas).
const mercadoParaMotor = (m = {}) => {
    const salida = {};
    for (const c of CAMPOS_MERCADO) if (presente(m[c])) salida[c] = m[c];
    return salida;
};

const piernasParaMotor = (piernas) =>
    piernas.map((p) => ({
        accion: p.accion,
        tipo: p.tipo,
        strike: p.strike,
        cantidad: p.cantidad,
        // MODELO → se recalcula con Black-Scholes; MERCADO → se respeta la prima dada
        prima: p.prima_origen === 'MERCADO' ? p.prima : null,
        iv: p.iv ?? null,
        fecha_vencimiento: p.fecha_vencimiento ?? null,
    }));

const diaISO = (f) => (f ? new Date(f).toISOString().slice(0, 10) : null);

// Igual que diaISO, pero devuelve null si la fecha no es válida (el motor se encarga de reportarla)
const diaISOSeguro = (f) => {
    if (!presente(f)) return null;
    const d = new Date(f);
    return isNaN(d) ? null : d.toISOString().slice(0, 10);
};

// simbolos_occ opcionales: { k1, k2 } (mismo estilo que primas). Devuelve [occK1, occK2] normalizados
// (trim + mayúsculas) o undefined en la pata que no traiga símbolo. Cada símbolo debe ser un OCC válido
// y coincidir con su pata en tipo y strike; también en fecha si la pata o el mercado tienen fecha_vencimiento,
// y en el subyacente si se pasa ticker. Cualquier diferencia → 400.
// validarSimbolosOCC: el símbolo OCC = TICKER + AAMMDD + C/P + strike × 1000 en 8 dígitos (ej. AAPL261218C00110000 = call 110 del 18-dic-2026).
//   Se revisa que coincida con la pata: tipo, strike (diferencia < 0.000001), fecha y ticker.
export const validarSimbolosOCC = (piernas, simbolos, fechaMercado, ticker) => {
    const salida = piernas.map(() => undefined);
    if (simbolos === undefined || simbolos === null) return salida;
    if (!esObjeto(simbolos)) throw boom.badRequest('simbolos_occ debe ser null o un objeto { k1, k2 }.');
    [['k1', 0], ['k2', 1]].forEach(([clave, i]) => {
        const valor = simbolos[clave];
        if (!presente(valor)) return;
        const pierna = piernas[i];
        if (!pierna) throw boom.badRequest(`simbolos_occ.${clave}: la posición no tiene esa pata.`);
        if (typeof valor !== 'string') throw boom.badRequest(`simbolos_occ.${clave} debe ser un texto.`);
        const simbolo = valor.trim().toUpperCase();
        let meta;
        try {
            meta = leerOCC(simbolo);
        } catch {
            throw boom.badRequest(
                `simbolos_occ.${clave} no es un símbolo OCC válido. Formato: TICKER + AAMMDD + C|P + strike×1000 en 8 dígitos (ej. AAPL261218C00110000).`
            );
        }
        if (ticker && meta.ticker !== String(ticker).trim().toUpperCase()) {
            throw boom.badRequest(`simbolos_occ.${clave} es de ${meta.ticker}, pero la posición es de ${String(ticker).trim().toUpperCase()}.`);
        }
        if (meta.tipo !== pierna.tipo) {
            throw boom.badRequest(`simbolos_occ.${clave} es un ${meta.tipo}, pero la pata ${clave} es ${pierna.tipo}.`);
        }
        if (Math.abs(meta.strike - Number(pierna.strike)) > 1e-6) {
            throw boom.badRequest(`simbolos_occ.${clave} tiene strike ${meta.strike}, pero la pata ${clave} tiene strike ${pierna.strike}.`);
        }
        const fecha = diaISOSeguro(pierna.fecha_vencimiento) ?? diaISOSeguro(fechaMercado);
        if (fecha && meta.fecha_vencimiento !== fecha) {
            throw boom.badRequest(`simbolos_occ.${clave} vence el ${meta.fecha_vencimiento}, pero la pata ${clave} vence el ${fecha}.`);
        }
        salida[i] = simbolo;
    });
    return salida;
};

// Ratio/Backspread: todas las patas del mismo tipo que la posición y con el mismo vencimiento
// verificarCoherencia: en un ratio todas las patas son del mismo tipo (todas CALL o todas PUT) y del mismo vencimiento.
const verificarCoherencia = (doc) => {
    const o = plano(doc);
    for (const [i, p] of o.piernas.entries()) {
        if (p.tipo !== o.tipo_opcion) {
            throw boom.badRequest(`piernas[${i}]: todas las patas deben ser ${o.tipo_opcion}, igual que la posición.`);
        }
    }
    const claves = new Set(o.piernas.map((p) => diaISO(p.fecha_vencimiento) ?? diaISO(o.mercado?.fecha_vencimiento) ?? 'MERCADO'));
    if (claves.size > 1) {
        throw boom.badRequest('Todas las patas de un Ratio Spread / Backspread deben tener el mismo vencimiento.');
    }
};

// Recalcula el análisis a partir de las patas y el mercado guardados
// recalcular: vuelve a analizar con el motor y copia primas, griegas y análisis al documento.
const recalcular = (doc) => {
    const o = plano(doc);
    const a = conMotor(() => analizarPosicion(piernasParaMotor(o.piernas), mercadoParaMotor(o.mercado)));
    const detalle = formatearPiernas(a.piernas);
    doc.piernas.forEach((p, i) => {
        if (detalle[i].prima_origen === 'MODELO') p.prima = detalle[i].prima;
        p.prima_origen = detalle[i].prima_origen;
        p.griegas = detalle[i].griegas;
    });
    doc.analisis = formatearAnalisis(a);
    return a;
};

const normalizarTicker = (valor) => {
    if (!presente(valor)) throw boom.badRequest('ticker es obligatorio.');
    const t = String(valor).trim().toUpperCase();
    if (!/^[A-Z0-9.\-]{1,10}$/.test(t)) throw boom.badRequest('ticker no es válido.');
    return t;
};

const escribirMercado = (doc, mercado) => {
    for (const c of CAMPOS_MERCADO) doc.set(`mercado.${c}`, presente(mercado[c]) ? mercado[c] : undefined);
};

const respuestaPiernas = (doc, pierna) => {
    const o = plano(doc);
    return { posicion_id: o._id, ...(pierna ? { pierna: plano(pierna) } : {}), piernas: o.piernas, analisis: o.analisis };
};

// ---------- CRUD de posiciones ----------

// GET /estrategias/ratio-spread?ticker=&variante=&estado=
export const listar = (query = {}) =>
    db(async () => {
        const filtro = {};
        if (presente(query.ticker)) filtro.ticker = String(query.ticker).trim().toUpperCase();
        if (presente(query.variante)) {
            filtro.variante = String(query.variante).trim().toUpperCase();
            if (!VARIANTES.includes(filtro.variante)) throw boom.badRequest(`variante debe ser ${VARIANTES.join(' o ')}.`);
        }
        if (presente(query.estado)) {
            filtro.estado = String(query.estado).trim().toUpperCase();
            if (!ESTADOS.includes(filtro.estado)) throw boom.badRequest(`estado debe ser uno de: ${ESTADOS.join(', ')}.`);
        }
        return RatioSpread.find(filtro).sort({ createdAt: -1 });
    });

// GET /estrategias/ratio-spread/:id
export const obtener = (id) => db(() => cargar(id));

// POST /estrategias/ratio-spread  (crea en BORRADOR con su análisis)
// crear: variante + tipo + K1 + K2 + ratio → patas → valida OCC → analiza → guarda en BORRADOR.
export const crear = (body) =>
    db(async () => {
        if (!esObjeto(body)) throw boom.badRequest('El cuerpo debe ser un objeto JSON.');
        if (!esObjeto(body.mercado)) throw boom.badRequest('mercado debe ser un objeto.');
        const ticker = normalizarTicker(body.ticker);

        const piernas = conMotor(() =>
            construirPiernasRatio({ variante: body.variante, tipo: body.tipo, k1: body.k1, k2: body.k2, ratio: body.ratio })
        );
        aplicarPrimas(piernas, body.primas);
        const simbolos = validarSimbolosOCC(piernas, body.simbolos_occ, body.mercado.fecha_vencimiento, ticker);
        const a = conMotor(() => analizarPosicion(piernas, body.mercado));

        const referencias = { estrategia_id: body.estrategia_id, cadena_id: body.cadena_id, usuario_id: body.usuario_id };
        await validarReferencias(referencias);

        const detalle = formatearPiernas(a.piernas);
        const doc = new RatioSpread({
            ticker,
            variante: String(body.variante).trim().toUpperCase(),
            tipo_opcion: String(body.tipo).trim().toUpperCase(),
            ratio: { corto: piernas[0].cantidad, largo: piernas[1].cantidad },
            estado: 'BORRADOR',
            mercado: Object.fromEntries(CAMPOS_MERCADO.filter((c) => presente(body.mercado[c])).map((c) => [c, body.mercado[c]])),
            piernas: piernas.map((p, i) => ({
                accion: p.accion,
                tipo: p.tipo,
                strike: p.strike,
                cantidad: p.cantidad,
                prima: detalle[i].prima_origen === 'MERCADO' ? p.prima : detalle[i].prima,
                prima_origen: detalle[i].prima_origen,
                griegas: detalle[i].griegas,
                simbolo_occ: simbolos[i],
            })),
            analisis: formatearAnalisis(a),
            ...Object.fromEntries(Object.entries(referencias).filter(([, v]) => presente(v))),
        });
        return doc.save();
    });

// PUT /estrategias/ratio-spread/:id  (solo BORRADOR; reconstruye las patas y recalcula)
//  - Lo que no se mande se toma de la posición guardada (k1 y k2 de sus dos patas).
//  - mercado se fusiona campo por campo (T y fecha_vencimiento se excluyen entre sí).
//  - Sin `primas` se conservan las primas de mercado de las patas que no cambiaron.
//  - Sin `simbolos_occ` (o sin su clave k1/k2) se conserva el simbolo_occ de las patas que no cambiaron
//    (mismo subyacente, acción, tipo, strike y cantidad, y cuyo OCC sigue coincidiendo con el vencimiento);
//    si no, se descarta. `simbolos_occ: null` quita los dos.
export const actualizar = (id, body) =>
    db(async () => {
        if (!esObjeto(body)) throw boom.badRequest('El cuerpo debe ser un objeto JSON.');
        if (!CAMPOS_PUT.some((c) => body[c] !== undefined)) {
            throw boom.badRequest(`No hay campos para actualizar. Campos permitidos: ${CAMPOS_PUT.join(', ')}.`);
        }
        const doc = await cargar(id);
        exigirBorrador(doc, 'modificar');
        const o = plano(doc);

        const ticker = body.ticker !== undefined ? normalizarTicker(body.ticker) : o.ticker;
        const variante = body.variante ?? o.variante;
        const tipo = body.tipo ?? o.tipo_opcion;
        const ratio = esObjeto(body.ratio) ? { ...o.ratio, ...body.ratio } : body.ratio === undefined ? o.ratio : body.ratio;

        if ((body.k1 === undefined || body.k2 === undefined) && o.piernas.length !== 2) {
            throw boom.badRequest('La posición ya no tiene exactamente 2 patas: manda k1 y k2.');
        }
        const k1 = body.k1 ?? o.piernas[0]?.strike;
        const k2 = body.k2 ?? o.piernas[1]?.strike;

        let mercado = mercadoParaMotor(o.mercado);
        if (body.mercado !== undefined) {
            if (!esObjeto(body.mercado)) throw boom.badRequest('mercado debe ser un objeto.');
            mercado = { ...mercado, ...body.mercado };
            if (body.mercado.T !== undefined && body.mercado.fecha_vencimiento === undefined) delete mercado.fecha_vencimiento;
            if (body.mercado.fecha_vencimiento !== undefined && body.mercado.T === undefined) delete mercado.T;
        }

        const piernas = conMotor(() => construirPiernasRatio({ variante, tipo, k1, k2, ratio }));
        if (body.primas !== undefined) {
            aplicarPrimas(piernas, body.primas);
        } else {
            piernas.forEach((p, i) => {
                const previa = o.piernas[i];
                if (
                    previa?.prima_origen === 'MERCADO' && previa.accion === p.accion && previa.tipo === p.tipo &&
                    previa.strike === p.strike && previa.cantidad === p.cantidad
                ) {
                    p.prima = previa.prima;
                }
            });
        }
        // OCC previos que siguen siendo válidos (pata sin cambios y mismo vencimiento)
        const conservados = piernas.map((p, i) => {
            const previa = o.piernas[i];
            const mismoContrato =
                presente(previa?.simbolo_occ) && ticker === o.ticker && previa.accion === p.accion &&
                previa.tipo === p.tipo && previa.strike === p.strike && previa.cantidad === p.cantidad;
            if (!mismoContrato) return undefined;
            // Si el vencimiento cambió, el OCC previo ya no corresponde: se descarta sin error
            try {
                const clave = i === 0 ? 'k1' : 'k2';
                return validarSimbolosOCC(piernas, { [clave]: previa.simbolo_occ }, mercado.fecha_vencimiento, ticker)[i];
            } catch {
                return undefined;
            }
        });
        let simbolos = conservados;
        if (body.simbolos_occ !== undefined) {
            // null → quita los dos; { k1 } o { k2 } → la clave enviada se valida (null/'' la quita)
            // y la que no se envía sigue la regla de conservación
            const nuevos = validarSimbolosOCC(piernas, body.simbolos_occ, mercado.fecha_vencimiento, ticker);
            simbolos = body.simbolos_occ === null
                ? nuevos
                : nuevos.map((v, i) => (Object.hasOwn(body.simbolos_occ, i === 0 ? 'k1' : 'k2') ? v : conservados[i]));
        }
        const a = conMotor(() => analizarPosicion(piernas, mercado));

        const referencias = {};
        for (const c of ['estrategia_id', 'cadena_id', 'usuario_id']) if (body[c] !== undefined) referencias[c] = body[c];
        await validarReferencias(referencias);

        const detalle = formatearPiernas(a.piernas);
        doc.ticker = ticker;
        doc.variante = String(variante).trim().toUpperCase();
        doc.tipo_opcion = String(tipo).trim().toUpperCase();
        doc.ratio = { corto: piernas[0].cantidad, largo: piernas[1].cantidad };
        escribirMercado(doc, mercado);
        doc.piernas = piernas.map((p, i) => ({
            accion: p.accion,
            tipo: p.tipo,
            strike: p.strike,
            cantidad: p.cantidad,
            prima: detalle[i].prima_origen === 'MERCADO' ? p.prima : detalle[i].prima,
            prima_origen: detalle[i].prima_origen,
            griegas: detalle[i].griegas,
            simbolo_occ: simbolos[i],
        }));
        doc.analisis = formatearAnalisis(a);
        for (const [c, v] of Object.entries(referencias)) doc.set(c, presente(v) ? v : undefined); // null/'' quita la referencia
        return doc.save();
    });

// DELETE /estrategias/ratio-spread/:id  (solo BORRADOR)
// eliminar: solo en BORRADOR.
export const eliminar = (id) =>
    db(async () => {
        const doc = await cargar(id);
        exigirBorrador(doc, 'eliminar');
        await doc.deleteOne();
        return doc;
    });

// ---------- CRUD del subdocumento piernas (cada cambio recalcula el análisis) ----------

const leerPierna = (body) => {
    if (!esObjeto(body)) throw boom.badRequest('El cuerpo debe ser un objeto JSON.');
    return Object.fromEntries(Object.entries(body).filter(([k]) => CAMPOS_PIERNA.includes(k)));
};

// Normaliza con el motor (acción/tipo en mayúsculas, números, errores → 400)
const normalizarPierna = (entrada) => {
    const [p] = conMotor(() => validarPiernas([entrada]));
    return {
        accion: p.accion,
        tipo: p.tipo,
        strike: p.strike,
        cantidad: p.cantidad,
        prima: p.prima ?? undefined,
        prima_origen: p.prima === null ? 'MODELO' : 'MERCADO',
        iv: p.iv ?? undefined,
        fecha_vencimiento: p.fecha_vencimiento ?? undefined,
        simbolo_occ: presente(entrada.simbolo_occ) ? String(entrada.simbolo_occ) : undefined,
    };
};

const buscarPierna = (doc, piernaId) => {
    validarObjectId(piernaId, 'El id de la pierna');
    const pierna = doc.piernas.id(piernaId);
    if (!pierna) throw boom.notFound('No se encontró la pierna requerida en esta posición.');
    return pierna;
};

// GET /:id/piernas
export const listarPiernas = (id) => db(async () => plano(await cargar(id)).piernas);

// GET /:id/piernas/:piernaId
export const obtenerPierna = (id, piernaId) => db(async () => plano(buscarPierna(await cargar(id), piernaId)));

// POST /:id/piernas
export const agregarPierna = (id, body) =>
    db(async () => {
        const entrada = leerPierna(body);
        const doc = await cargar(id);
        exigirBorrador(doc, 'modificar las patas de');
        doc.piernas.push(normalizarPierna(entrada));
        verificarCoherencia(doc);
        recalcular(doc);
        await doc.save();
        return respuestaPiernas(doc, doc.piernas[doc.piernas.length - 1]);
    });

// PUT /:id/piernas/:piernaId  (solo manda lo que cambia)
export const actualizarPierna = (id, piernaId, body) =>
    db(async () => {
        const entrada = leerPierna(body);
        if (Object.keys(entrada).length === 0) {
            throw boom.badRequest(`No hay campos para actualizar. Campos permitidos: ${CAMPOS_PIERNA.join(', ')}.`);
        }
        const doc = await cargar(id);
        exigirBorrador(doc, 'modificar las patas de');
        const pierna = buscarPierna(doc, piernaId);
        const actual = plano(pierna);

        const combinada = { ...Object.fromEntries(CAMPOS_PIERNA.map((c) => [c, actual[c]])), ...entrada };
        // La prima de mercado era de otro contrato: si cambia tipo, strike o vencimiento sin dar prima nueva, se recalcula
        const cambioContrato =
            (entrada.tipo !== undefined && String(entrada.tipo).toUpperCase() !== actual.tipo) ||
            (entrada.strike !== undefined && Number(entrada.strike) !== actual.strike) ||
            (entrada.fecha_vencimiento !== undefined && diaISO(entrada.fecha_vencimiento) !== diaISO(actual.fecha_vencimiento));
        if (entrada.prima === undefined) {
            combinada.prima = cambioContrato || actual.prima_origen !== 'MERCADO' ? null : actual.prima;
        }
        const nueva = normalizarPierna(combinada);
        for (const c of [...CAMPOS_PIERNA, 'prima_origen']) pierna.set(c, nueva[c]);

        verificarCoherencia(doc);
        recalcular(doc);
        await doc.save();
        return respuestaPiernas(doc, doc.piernas.id(piernaId));
    });

// DELETE /:id/piernas/:piernaId
export const eliminarPierna = (id, piernaId) =>
    db(async () => {
        const doc = await cargar(id);
        exigirBorrador(doc, 'modificar las patas de');
        const pierna = buscarPierna(doc, piernaId);
        if (doc.piernas.length <= 1) throw boom.badRequest('La posición debe conservar al menos una pierna.');
        const eliminada = plano(pierna);
        // se reasigna el arreglo (en vez de $pull) para que funcione igual en cualquier servidor compatible con MongoDB
        doc.piernas = doc.piernas.filter((p) => String(p._id) !== String(piernaId));
        verificarCoherencia(doc);
        recalcular(doc);
        await doc.save();
        return { ...respuestaPiernas(doc), pierna_eliminada: eliminada };
    });

// ---------- /legs [G]: patas de una posición, localizadas por el id de la pierna ----------

// /legs: las mismas piernas, pero buscadas por el id de la pierna (sin saber de qué posición son).
const posicionDePierna = async (piernaId) => {
    validarObjectId(piernaId, 'El id de la pierna');
    const doc = await RatioSpread.findOne({ 'piernas._id': piernaId });
    if (!doc) throw boom.notFound('No se encontró la pierna requerida en ninguna posición.');
    return doc;
};

const verificarPosicion = (doc, posicionId) => {
    if (presente(posicionId) && String(doc._id) !== String(posicionId)) {
        throw boom.badRequest('La pierna no pertenece a la posición indicada en posicion_id.');
    }
};

// GET /legs?posicion_id=
export const listarLegs = (query = {}) =>
    db(async () => {
        if (!presente(query.posicion_id)) throw boom.badRequest('Falta el parámetro posicion_id.');
        return plano(await cargar(String(query.posicion_id))).piernas;
    });

// GET /legs/:piernaId
export const obtenerLeg = (piernaId) =>
    db(async () => plano((await posicionDePierna(piernaId)).piernas.id(piernaId)));

// POST /legs  { posicion_id, accion, tipo, strike, cantidad, ... }
export const crearLeg = (body) =>
    db(async () => {
        if (!esObjeto(body)) throw boom.badRequest('El cuerpo debe ser un objeto JSON.');
        if (!presente(body.posicion_id)) throw boom.badRequest('posicion_id es obligatorio.');
        return agregarPierna(String(body.posicion_id), body);
    });

// PUT /legs/:piernaId
export const actualizarLeg = (piernaId, body) =>
    db(async () => {
        if (!esObjeto(body)) throw boom.badRequest('El cuerpo debe ser un objeto JSON.');
        const doc = await posicionDePierna(piernaId);
        verificarPosicion(doc, body.posicion_id);
        return actualizarPierna(String(doc._id), piernaId, body);
    });

// DELETE /legs/:piernaId[?posicion_id=]
export const eliminarLeg = (piernaId, query = {}) =>
    db(async () => {
        const doc = await posicionDePierna(piernaId);
        verificarPosicion(doc, query.posicion_id);
        return eliminarPierna(String(doc._id), piernaId);
    });

// =====================================================================================================
// ARCHIVO: services/ordenSegura.service.js  →  CANDADO PARA NO MANDAR LA MISMA ORDEN DOS VECES
// EN UNA FRASE: antes de mandar una orden real se "aparta" la posición en Mongo; si otra petición llega al mismo tiempo, recibe 409.
// =====================================================================================================
// Envío seguro de órdenes a un broker, compartido por todas las estrategias (Wheel, PMCC, Ratio, Coberturas).
//
// Problema que resuelve: si llegan dos peticiones al mismo tiempo (doble clic, reintento del navegador), las dos leían
// "sin orden" y las dos mandaban la orden: dos órdenes reales en Alpaca. Dos protecciones:
//   1. apartar(): antes de llamar al broker, marca el documento en UNA operación atómica de MongoDB ("márcalo solo si
//      nadie lo marcó"). La segunda petición no logra marcarlo y recibe 409 sin mandar nada.
//   2. client_order_id fijo por operación: Alpaca no acepta dos órdenes con el mismo id. Si la primera sí llegó pero la
//      respuesta se perdió (corte de red), al reintentar Alpaca la rechaza y aquí se recupera la orden original.
import boom from '@hapi/boom';

// Si una petición se cae a la mitad, el candado vence solo a los 2 minutos
// CANDADO_MS = 2 × 60 × 1000 = 2 minutos [Equipo]: más que lo que tarda una orden normal; si el servidor se cae, el candado se libera solo.
export const CANDADO_MS = 2 * 60 * 1000;

// Aparta el documento para mandar una orden. `condiciones` se suman al filtro (por ejemplo, que siga sin orden).
// ruta: a dónde mandar al usuario en el mensaje del 409.
export const apartar = async (Model, doc, condiciones = {}, ruta = null) => {
    const ahora = new Date();
    // findOneAndUpdate es ATÓMICO: "busca y marca" en un solo paso, así dos peticiones no pueden marcar la misma posición.
    //   Condición: mismo estado + (sin candado O candado de hace más de 2 minutos).
    const apartado = await Model.findOneAndUpdate(
        {
            _id: doc._id,
            estado: doc.estado,
            ...condiciones,
            $or: [
                { 'broker.enviando': { $ne: true } },
                { 'broker.enviando_desde': { $lt: new Date(ahora.getTime() - CANDADO_MS) } },
            ],
        },
        { $set: { 'broker.enviando': true, 'broker.enviando_desde': ahora } },
        { new: true }
    );
    if (!apartado) {
        throw boom.conflict(
            'Otra solicitud ya está mandando una orden para esta posición (o la posición cambió). '
            + (ruta ? `Espera unos segundos y consulta GET ${ruta}.` : 'Espera unos segundos y vuelve a consultarla.')
        );
    }
};

// Quita el candado (siempre, haya salido bien o mal el envío)
export const liberar = async (Model, id) => {
    try {
        await Model.updateOne({ _id: id }, { $unset: { 'broker.enviando': '', 'broker.enviando_desde': '' } });
    } catch (error) {
        console.error(`ordenSegura: no se pudo quitar el candado de ${id} (vence solo en 2 minutos).`, error);
    }
};

// Manda la orden. Si Alpaca dice que el client_order_id ya existe, recupera esa orden en vez de mandar otra.
// Traduce los rechazos: mercado cerrado → 400, problema de la cuenta → 422, cualquier otro → 502.
// enviarSinDuplicar — traducción de errores del broker:
//   client_order_id repetido → la orden ya había llegado: se recupera en vez de mandar otra.
//   "market hours" → 400 (bolsa cerrada; abre 9:30 a 16:00 hora de Nueva York = en CDMX 8:30 a 15:00 en invierno y 7:30 a 14:00 en verano).
//   sin fondos / sin permiso → 422 (badData); cualquier otro → 502 (badGateway).
export const enviarSinDuplicar = async (broker, orden) => {
    try {
        return await broker.enviarOrden(orden);
    } catch (error) {
        if (error.isBoom && error.output.statusCode === 503) throw error; // broker sin configurar
        const motivo = String(error.message);
        if (orden.client_order_id && /client_order_id/i.test(motivo) && /unique|exist|duplicate/i.test(motivo)) {
            return broker.consultarOrdenPorClienteId(orden.client_order_id);
        }
        if (motivo.toLowerCase().includes('market hours')) {
            throw boom.badRequest('La bolsa de valores está cerrada. Las órdenes de opciones solo se pueden enviar de 9:30 AM a 4:00 PM (hora de Nueva York).');
        }
        if (/insufficient|buying power|uncovered|not enough|not allowed|permission/i.test(motivo)) {
            throw boom.badData(`El broker rechazó la orden: ${motivo}`);
        }
        throw boom.badGateway(`El broker rechazó la orden: ${motivo}`);
    }
};

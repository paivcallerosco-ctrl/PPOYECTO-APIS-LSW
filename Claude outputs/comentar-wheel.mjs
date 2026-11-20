// Agrega un comentario de "para qué sirve" arriba de cada función de wheel.service.js.
// Uso (desde la raíz del proyecto):  node comentar-wheel.mjs
// Solo AGREGA líneas de comentario; no cambia ni una línea de código. Si ya se corrió, no hace nada.
import fs from 'node:fs';

const ARCHIVO = process.argv[2] ?? 'src/api/v2/services/wheel.service.js';
const MARCA = '// [explicación]';

// [inicio exacto de la línea de la función, comentario]
const COMENTARIOS = [
  ['const r2 = ', 'Redondea un número a 2 decimales (dinero). Ej: r2(415.00000001) → 415.'],
  ['const presente = ', 'true si el valor SÍ vino (no es undefined, null ni texto vacío). Sirve para saber si un campo opcional se mandó.'],
  ['const calcularT = ', 'Convierte la fecha de vencimiento en años que faltan (T de Black-Scholes). Fecha inválida → null; vencida → negativo.'],
  ['const numeroEnRango = ', 'Valida un número opcional (volatilidad, tasa): si no vino usa el valor por defecto; si viene fuera de [min, max] lanza 400.'],
  ['const esOpcion = ', 'true si la posición es una opción (put o call) y no las ACCIONES del ciclo.'],
  ['const primaTotal = ', 'Prima total en dólares de una opción: prima por acción × 100 × contratos.'],
  ['const primaNeta = ', 'Prima que te quedaste por acción: lo cobrado menos lo que pagaste al recomprarla (si se recompró).'],
  ['const realizadoOpcion = ', 'Ganancia ya realizada (USD) de una opción terminada: prima neta × 100 × contratos.'],
  ['const putAsignadoDe = ', 'Busca en el ciclo el put que fue ASIGNADO (el que te hizo comprar las acciones).'],
  ['const costoBaseCiclo = ', 'Costo base por acción del ciclo: strike del put asignado − todas las primas cobradas (put, puts rolados y calls).\n// Es el precio mínimo al que conviene vender las acciones con la call para no perder.'],
  ['const precioCompraAcciones = ', 'Precio por acción al que se compraron las acciones: el strike del put asignado.'],
  ['const actualizarCostoBaseAcciones = ', 'Recalcula y guarda en Mongo el costo base de las acciones abiertas del ciclo (después de llenar, cancelar o borrar una call).'],
  ['export const analizar = ', 'POST /analizar. Calcula SIN guardar: delta, theta, capital necesario, rendimiento anualizado, probabilidad de asignación\n// y punto de equilibrio de un put en efectivo o una call cubierta (Black-Scholes con volatilidad y tasa).'],
  ['export const crear = ', 'POST /estrategias/wheel. Guarda un put en efectivo (abre ciclo nuevo) o una call cubierta (sobre las acciones del ciclo).\n// Queda en BORRADOR hasta /ejecutar; con simulacion:true queda ABIERTA sin broker. La call valida: acciones abiertas,\n// mismo ticker, una sola call a la vez, contratos = acciones y strike ≥ costo base. Usa transacción de Mongo.'],
  ['export const avanzar = ', 'PUT /:id/avanzar. Registra qué pasó al vencer: ASIGNAR (put → crea las ACCIONES), EJERCER (call → vende acciones y\n// cierra el ciclo) o EXPIRAR (te quedas la prima). Solo con la posición ABIERTA. Cancela órdenes de cerrar/rolar pendientes.'],
  ['export const resumenCiclo = ', 'GET /ciclos/:ciclo_id/resumen. P&L REALIZADO del ciclo: primas cobradas y realizadas, costos de recompra,\n// ganancia de las acciones (strike call − strike put) y costo base. Incluye el historial de posiciones.'],
  ['export const listar = ', 'GET /estrategias/wheel. Lista posiciones con filtros (ticker, estado, ciclo_id, estrategia_id) y paginación (limite, pagina).'],
  ['const cotizacion = ', 'Pide al broker el bid/ask actual de la opción y regresa { bid, ask, mid }. Sin cotización (mercado cerrado) → null.'],
  ['const redondearTick = ', 'Redondea un precio al incremento válido de opciones: $0.01 abajo de $3 y $0.05 desde $3 (si no, el broker rechaza la orden).'],
  ['const resolverLimite = ', 'Decide el precio límite de la VENTA al ejecutar: el número que mandes, "BID"/"MID" de la cadena, la prima guardada\n// o el MID. Nunca abajo del bid. Regresa { limite, origen } para explicar de dónde salió.'],
  ['const verificarAntesDeEnviar = ', 'Revisa ANTES de mandar la orden: put → que alcance el poder de compra (colateral); call → que tengas las 100×contratos\n// acciones en el broker. Así devuelve un 422 claro en vez del rechazo del broker.'],
  ['const nombresDe = ', 'Nombres con que se pudo guardar un broker en Mongo (las posiciones viejas sin nombre cuentan como Alpaca).'],
  ['const filtroBroker = ', 'Filtro de Mongo: solo posiciones mandadas al broker de esta petición (cabecera x-broker).'],
  ['const esDelBroker = ', 'true si la posición se mandó al broker de esta petición.'],
  ['const operacionPendiente = ', 'Regresa la orden de CERRAR o ROLAR que sigue esperando en el broker, o null si no hay.'],
  ['const apartar = ', 'Candado: marca la posición como "mandando orden" en Mongo. Si otra petición ya la apartó, lanza 409 (evita órdenes dobles).'],
  ['const liberar = ', 'Quita el candado de apartar() cuando termina el envío (salga bien o mal).'],
  ['export const ejecutar = ', 'POST /:id/ejecutar. Manda al broker la orden límite de VENTA de la opción (sell to open). Pasos: valida estado,\n// arma el símbolo OCC, pone candado, calcula precio límite, verifica colateral/acciones, envía con client_order_id\n// único (wheel-{id}-abrir) y deja la posición ENVIADA con los datos de la orden.'],
  ['export const seguimiento = ', 'GET /:id/seguimiento. Pregunta al broker cómo va la orden: llena → ABIERTA con la prima real de ejecución;\n// cancelada/expirada/rechazada → CANCELADA (o ABIERTA con los contratos que sí se llenaron). Si ya estaba ABIERTA\n// y hay una orden de cerrar/rolar pendiente, revisa esa.'],
  ['const valorOpcionActual = ', 'Cuánto vale HOY una opción abierta por acción: el mid del broker; sin cotización, su valor intrínseco.'],
  ['export const estadoEnVivo = ', 'GET /ciclos/:ciclo_id/vivo. P&L FLOTANTE del ciclo a precio de hoy: primas ya realizadas + ganancia/pérdida de lo\n// abierto (acciones y opciones). Aplica la regla del 50%: sugiere cerrar si ya ganaste la mitad de la prima.'],
  ['export const obtener = ', 'GET /:id. Regresa una posición por su _id (400 si el id es inválido, 404 si no existe).'],
  ['export const eliminar = ', 'DELETE /:id. Borra una posición que no tiene orden viva en el broker (BORRADOR, ABIERTA simulada o CANCELADA).\n// Las ACCIONES de un ciclo no se borran solas. Si era call, recalcula el costo base.'],
  ['export const eliminarCiclo = ', 'DELETE /ciclos/:ciclo_id. Borra todas las posiciones de un ciclo (para limpiar pruebas). No deja si algo sigue abierto en el broker.'],
  ['const simboloDe = ', 'Símbolo OCC de la opción (ej. AAPL261218P00340000): el guardado o el que se arma con ticker, fecha, tipo y strike.'],
  ['const cantidadAlpaca = ', 'Cantidad con signo de una posición del broker: corta (vendida) = negativa, larga = positiva.'],
  ['const sugerenciaPara = ', 'Texto con qué hacer cuando una posición de la API no cuadra con el broker (ejecutar, seguimiento, ASIGNAR, EXPIRAR o EJERCER).'],
  ['export const sincronizar = ', 'GET /sincronizar. Compara (solo lectura) lo que dice Mongo contra las posiciones reales del broker: coinciden,\n// diferencias (con sugerencia), solo_en_alpaca y solo_en_api. No cambia nada.'],
  ['const resumenOperacion = ', 'Versión corta de una operación de cerrar/rolar para las respuestas (tipo, estado, orden, precios).'],
  ['const guardarJuntos = ', 'Guarda varios documentos en UNA transacción: o se guardan todos o ninguno (al rolar: la opción vieja y la nueva).'],
  ['const marcarRecomprada = ', 'Marca la opción como RECOMPRADA al precio dado (su ganancia queda en prima − recompra) y pone la fecha de cierre.'],
  ['const armarRol = ', 'Al rolar: marca la opción vieja RECOMPRADA y arma (sin guardar) la nueva posición ABIERTA en el mismo ciclo.'],
  ['const aplicarOperacion = ', 'Aplica una orden de CERRAR o ROLAR que ya se llenó: toma los precios reales de la orden y actualiza la posición\n// (y arma la nueva si es rol). Regresa la nueva posición o null.'],
  ['const guardarOperacion = ', 'Guarda los cambios de cerrar/rolar (con transacción si hay posición nueva) y recalcula el costo base si era call.'],
  ['const revisarOperacion = ', 'Consulta en el broker la orden pendiente de cerrar/rolar: llena → se aplica; cancelada/rechazada/expirada → CANCELADA.'],
  ['const cargarParaOperar = ', 'Carga la posición y valida que se pueda cerrar o rolar: que sea opción, que esté ABIERTA y sin otra orden pendiente.'],
  ['const resolverLimiteCompra = ', 'Precio límite de la RECOMPRA: el número que mandes, "MID" (por defecto, nunca arriba del ask) o "ASK".'],
  ['export const cerrar = ', 'POST /:id/cerrar. Recompra la opción antes de vencer (buy to close), útil con la regla del 50%. En simulación lo registra\n// directo; con broker manda la orden y la posición queda ABIERTA hasta que /seguimiento vea que se llenó.'],
  ['const leerContratos = ', 'De la cadena del broker saca los contratos de un tipo (PUT/CALL) con bid/ask válidos, mid y delta.'],
  ['const fechaISO = ', 'Fecha en formato AAAA-MM-DD.'],
  ['const diasHasta = ', 'Días que faltan para una fecha (puede tener decimales).'],
  ['export const rolar = ', 'POST /:id/rolar. Recompra la opción actual y vende otra más lejana en UNA orden de 2 patas (mleg). Reglas: vence después;\n// put con strike ≤ actual y fuera del dinero; call con strike ≥ costo base y fuera del dinero; delta ≈ 0.30 a 30-45 días;\n// solo con crédito salvo permitir_debito. En simulación se manda todo a mano.'],
  ['export const detectarEventos = ', 'GET/POST /detectar. Lee en el broker las actividades OPASN (asignación) y OPEXP (expiración) de tus opciones abiertas.\n// GET solo dice qué encontró; POST (aplicar=true) corre avanzar() en cada una.'],
];

let texto = fs.readFileSync(ARCHIVO, 'utf8');
if (texto.includes(MARCA)) { console.log('Ya tiene los comentarios; no se cambió nada.'); process.exit(0); }
const fin = texto.includes('\r\n') ? '\r\n' : '\n';
const lineas = texto.split(/\r?\n/);
const faltan = [];
for (const [inicio, comentario] of COMENTARIOS) {
  const idx = lineas.map((l, i) => (l.startsWith(inicio) ? i : -1)).filter((i) => i >= 0);
  if (idx.length !== 1) { faltan.push(`${inicio} (${idx.length} coincidencias)`); continue; }
  const bloque = `${MARCA} ${comentario}`.split('\n');
  lineas.splice(idx[0], 0, ...bloque);
}
if (faltan.length) { console.error('No se cambió nada. No encontré exactamente una vez:\n  ' + faltan.join('\n  ')); process.exit(1); }
fs.writeFileSync(ARCHIVO, lineas.join(fin));
console.log(`Listo: ${COMENTARIOS.length} funciones comentadas en ${ARCHIVO}`);

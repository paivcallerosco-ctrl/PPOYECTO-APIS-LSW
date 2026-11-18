// Decide qué posiciones de The Wheel son PRUEBAS que se pueden borrar (las de "solo_en_api" de /sincronizar).
// Lógica pura (sin base de datos) para poder probarla. La usa scripts/limpiar-pruebas-wheel.js.
//
// Reglas (de la más importante a la menos):
//   1. Un ciclo con CUALQUIER posición que tenga orden en Alpaca (broker.orden_id) NUNCA se toca: es real.
//   2. Se borra un ciclo completo solo si ninguna posición tiene orden y alguna sigue ENVIADA o ABIERTA
//      (por eso aparece en solo_en_api). Se borra el ciclo entero para no dejar acciones o calls huérfanas.
//   3. Una posición sin ciclo_id se evalúa sola, con las mismas reglas.
//   4. Los ciclos en BORRADOR no se tocan (pueden ser posiciones que el usuario todavía va a mandar).
//   5. Se puede excluir ciclos a mano y limitar a un ticker.

const VIVAS = ['ENVIADA', 'ABIERTA'];
const tieneOrden = (p) => Boolean(p?.broker?.orden_id);

export const elegirPruebasParaBorrar = (posiciones = [], { excluir = [], ticker = null } = {}) => {
    const excluidos = new Set(excluir.map((c) => String(c).trim()).filter(Boolean));
    const filtroTicker = ticker ? String(ticker).trim().toUpperCase() : null;

    // Agrupar: por ciclo_id; las que no tienen ciclo van cada una en su propio grupo
    const grupos = new Map();
    for (const p of posiciones) {
        const clave = p.ciclo_id ? `ciclo:${p.ciclo_id}` : `suelta:${p._id}`;
        if (!grupos.has(clave)) grupos.set(clave, { ciclo_id: p.ciclo_id ?? null, posiciones: [] });
        grupos.get(clave).posiciones.push(p);
    }

    const borrar = [];
    const conservar = [];
    for (const g of grupos.values()) {
        const tickers = [...new Set(g.posiciones.map((p) => p.ticker))];
        const resumen = {
            ciclo_id: g.ciclo_id,
            tickers,
            posiciones: g.posiciones.length,
            estados: [...new Set(g.posiciones.map((p) => p.estado))],
            ids: g.posiciones.map((p) => String(p._id)),
        };

        if (g.posiciones.some(tieneOrden)) { conservar.push({ ...resumen, motivo: 'Tiene una orden en Alpaca (es real).' }); continue; }
        if (g.ciclo_id && excluidos.has(String(g.ciclo_id))) { conservar.push({ ...resumen, motivo: 'Excluido a mano.' }); continue; }
        if (filtroTicker && !tickers.includes(filtroTicker)) { conservar.push({ ...resumen, motivo: `No es de ${filtroTicker}.` }); continue; }
        if (!g.posiciones.some((p) => VIVAS.includes(p.estado))) {
            conservar.push({ ...resumen, motivo: 'No tiene posiciones ENVIADA ni ABIERTA (no aparece en solo_en_api).' });
            continue;
        }
        borrar.push({ ...resumen, motivo: 'Nunca se mandó a Alpaca y sigue abierta en la API: es una prueba o simulación.' });
    }

    return {
        borrar,
        conservar,
        total_posiciones_a_borrar: borrar.reduce((a, g) => a + g.posiciones, 0),
    };
};
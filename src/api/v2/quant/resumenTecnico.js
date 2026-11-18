// Resumen técnico explicable que usan las recomendaciones: JUNTA el core técnico y el de indicadores.
// Este archivo es el único que conoce a los dos; cada core sigue siendo independiente y no importa al otro.
// Puntaje de −1 (bajista) a +1 (alcista) con pesos explícitos, para que se vea qué aportó cada parte:
//   tendencia 40% (técnico: precio contra EMA20 y su pendiente), MACD 35% y RSI 25% (indicadores).
// El ADX no suma al puntaje: dice si la tendencia tiene fuerza. Si falta algún componente se marca "degradado".
import { analizarIndicadores } from './indicadores.js';
import { analizarTendencia } from './tecnico.js';
import { r2 } from './matematica.js';

export const PESOS_TECNICO = { tendencia: 0.40, macd: 0.35, rsi: 0.25 };

export const analizarTecnico = (barras = []) => {
    const tec = analizarTendencia(barras);
    const ind = analizarIndicadores(barras);

    const componentes = {};
    if (tec.componente_tendencia != null) componentes.tendencia = tec.componente_tendencia;
    if (ind.componentes.macd != null) componentes.macd = ind.componentes.macd;
    if (ind.componentes.rsi != null) componentes.rsi = ind.componentes.rsi;

    const pesoUsado = Object.keys(componentes).reduce((a, c) => a + PESOS_TECNICO[c], 0);
    const puntaje = pesoUsado > 0
        ? Object.entries(componentes).reduce((a, [c, v]) => a + PESOS_TECNICO[c] * v, 0) / pesoUsado
        : null;
    const sesgo = puntaje == null ? 'SIN_DATOS' : puntaje > 0.2 ? 'ALCISTA' : puntaje < -0.2 ? 'BAJISTA' : 'NEUTRAL';

    const hay = new Set([...tec.faltantes, ...ind.faltantes]);
    const faltantes = ['EMA20', 'RSI', 'MACD', 'ADX', 'BOLLINGER'].filter((f) => hay.has(f));

    return {
        precio: tec.precio, // compatibilidad: es el CIERRE de la última barra, nunca el spot actual
        fecha_ultima_barra: tec.fecha_ultima_barra,
        barras_usadas: tec.barras_usadas,
        indicadores: {
            ema20: tec.ema20,
            rsi14: ind.rsi14,
            macd: ind.macd,
            adx14: tec.adx14,
            bollinger: tec.bollinger,
            atr14: ind.atr14,
        },
        puntaje: r2(puntaje),
        sesgo,
        fuerza_tendencia: tec.fuerza_tendencia,
        aportes: Object.fromEntries(Object.entries(componentes).map(([c, v]) => [c, { valor: r2(v), peso: PESOS_TECNICO[c] }])),
        degradado: faltantes.length > 0,
        faltantes,
        evidencia: [tec.evidencia[0], ind.evidencia.find((e) => e.startsWith('RSI')), ind.evidencia.find((e) => e.startsWith('Histograma')),
            tec.evidencia.find((e) => e.startsWith('ADX')), tec.evidencia.find((e) => e.startsWith('%B'))].filter(Boolean),
    };
};

// Efecto del análisis técnico en una estrategia (mismo formato que el de noticias):
//   { accion: 'DESCARTAR' | 'BAJAR' | 'SUBIR' | 'NINGUNA', factor, motivo }
// Solo actúa con tendencia FUERTE (ADX ≥ 25): sin fuerza, la dirección no es confiable.
export const efectoTecnicoEnEstrategia = (tecnico, estrategia) => {
    if (!tecnico || tecnico.sesgo === 'SIN_DATOS') return { accion: 'NINGUNA', factor: 1, motivo: 'Sin datos técnicos suficientes.' };
    const fuerte = ['FUERTE', 'MUY_FUERTE'].includes(tecnico.fuerza_tendencia);
    const detalle = `sesgo ${tecnico.sesgo}, puntaje ${tecnico.puntaje}, ADX ${tecnico.indicadores?.adx14?.adx ?? '—'}`;

    if (fuerte && tecnico.sesgo === 'BAJISTA') {
        if (estrategia === 'wheel') {
            return { accion: 'DESCARTAR', factor: 0, motivo: `Tendencia bajista fuerte (${detalle}): el put probablemente se asigne con pérdida.` };
        }
        if (estrategia === 'pmcc') return { accion: 'BAJAR', factor: 0.7, motivo: `Tendencia bajista fuerte (${detalle}): la LEAPS pierde valor.` };
    }
    if (fuerte && tecnico.sesgo === 'ALCISTA' && ['wheel', 'pmcc'].includes(estrategia)) {
        return { accion: 'SUBIR', factor: 1.1, motivo: `Tendencia alcista fuerte (${detalle}): favorece a la estrategia.` };
    }
    return { accion: 'NINGUNA', factor: 1, motivo: `Sin efecto (${detalle}).` };
};

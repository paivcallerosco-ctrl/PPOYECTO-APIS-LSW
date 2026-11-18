// =====================================================================================================
// ARCHIVO: quant/resumenTecnico.js  →  RESUMEN QUE USA EL RECOMENDADOR
// QUÉ: junta el core Técnico (tendencia) y el core de Indicadores (RSI, MACD) en una sola calificación
//      de −1 (bajista) a +1 (alcista), y dice si eso sube, baja o descarta una estrategia.
// POR QUÉ aquí y no en los cores: los cores no se conocen entre sí (independientes). Este es el ÚNICO
//      archivo que usa a los dos, como un "juez" que lee ambos reportes.
// =====================================================================================================
// Resumen técnico explicable que usan las recomendaciones: JUNTA el core técnico y el de indicadores.
// Este archivo es el único que conoce a los dos; cada core sigue siendo independiente y no importa al otro.
// Puntaje de −1 (bajista) a +1 (alcista) con pesos explícitos, para que se vea qué aportó cada parte:
//   tendencia 40% (técnico: precio contra EMA20 y su pendiente), MACD 35% y RSI 25% (indicadores).
// El ADX no suma al puntaje: dice si la tendencia tiene fuerza. Si falta algún componente se marca "degradado".
import { analizarIndicadores } from './indicadores.js';
import { analizarTendencia } from './tecnico.js';
import { r2 } from './matematica.js';

// Pesos de la calificación [Equipo] (suman 1.00):
//   tendencia 0.40 → lo más importante para opciones de semanas es hacia dónde va el precio.
//   macd 0.35      → confirma si el impulso acompaña a la tendencia.
//   rsi 0.25       → solo matiza (sobrecompra/sobreventa), por eso pesa menos.
//   Es una suma ponderada (método MCDA: decisión con varios criterios).
export const PESOS_TECNICO = { tendencia: 0.40, macd: 0.35, rsi: 0.25 };

// analizarTecnico(barras): corre los dos cores con las mismas velas y los combina.
//   FÓRMULA: puntaje = Σ (peso × componente) / Σ pesos usados.
//     Se divide entre los pesos USADOS para que, si falta un componente, los demás se re-escalen.
//   EJEMPLO: tendencia +0.75, MACD +0.5, RSI −0.25
//     → (0.40×0.75 + 0.35×0.5 + 0.25×(−0.25)) / 1.00 = 0.30 + 0.175 − 0.0625 = 0.41 → ALCISTA.
//   SESGO: > 0.2 ALCISTA, < −0.2 BAJISTA, en medio NEUTRAL. El ±0.2 es una "zona muerta" [Equipo] para no
//     llamar alcista a algo que apenas se movió.
//   VARIABLES: tec = resultado del core Técnico; ind = resultado del core de Indicadores;
//     componentes = los −1..+1 disponibles; pesoUsado = suma de sus pesos; puntaje; sesgo.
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

    // Junta los faltantes de los dos cores en un orden fijo (EMA20, RSI, MACD, ADX, BOLLINGER).
    const hay = new Set([...tec.faltantes, ...ind.faltantes]);
    const faltantes = ['EMA20', 'RSI', 'MACD', 'ADX', 'BOLLINGER'].filter((f) => hay.has(f));

    // Respuesta: los valores de los dos cores bajo "indicadores", el puntaje, el sesgo, la fuerza (del ADX),
    // cuánto aportó cada parte (aportes) y 5 frases de evidencia, una por indicador.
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
// efectoTecnicoEnEstrategia(tecnico, estrategia): qué hace la tendencia con cada estrategia.
//   Solo actúa si la tendencia es FUERTE (ADX ≥ 25) [Wilder]: con ADX bajo la dirección no es confiable.
//   REGLAS [Equipo]:
//     bajista fuerte + Wheel → DESCARTAR (factor 0): el put que vendes probablemente te lo asignen con pérdida.
//     bajista fuerte + PMCC  → BAJAR (factor 0.7, −30%): la LEAPS (call larga) pierde valor.
//     alcista fuerte + Wheel o PMCC → SUBIR (factor 1.1, +10%): el precio va a favor.
//     cualquier otro caso (o Ratio, Backspread, Gamma) → NINGUNA (factor 1): esas dependen de la volatilidad,
//     no de la dirección.
//   "factor" multiplica la calificación de la estrategia; "motivo" es el texto que se le muestra al usuario.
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

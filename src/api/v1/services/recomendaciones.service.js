import boom from '@hapi/boom';
import { getBroker } from './brokers/index.js';
import { leerOCC } from '../utils/occ.js'; // <-- Importante para leer el strike del OCC

// Caché en memoria
let cache = {
    actualizado_en: null,
    mercado_abierto: false,
    wheel: [],
    error: null
};

const TICKERS_BASE = ['AAPL', 'MSFT', 'GOOGL', 'AMZN', 'NVDA', 'META', 'TSLA', 'JPM', 'V', 'JNJ', 'WMT', 'PG', 'HD', 'CVX', 'LLY', 'MRK', 'ABBV', 'PEP', 'KO', 'AVGO'];

// Calcula la Volatilidad Histórica (desviación estándar de retornos logarítmicos)
const calcularHV = (barras, dias = 20) => {
    if (!barras || barras.length < dias + 1) return null;
    const cierres = barras.slice(-(dias + 1)).map(b => b.c);
    const retornos = [];
    for (let i = 1; i < cierres.length; i++) {
        retornos.push(Math.log(cierres[i] / cierres[i - 1]));
    }
    const media = retornos.reduce((a, b) => a + b, 0) / retornos.length;
    const varianza = retornos.reduce((a, b) => a + Math.pow(b - media, 2), 0) / (retornos.length - 1);
    return Math.sqrt(varianza * 252); // Anualizada (252 días de trading)
};

// Verifica si el mercado está abierto (hora de Nueva York)
const esMercadoAbierto = () => {
    const ahora = new Date();
    // Convertir a hora de Nueva York (EST/EDT)
    const ny = new Date(ahora.toLocaleString('en-US', { timeZone: 'America/New_York' }));
    const dia = ny.getDay();
    const hora = ny.getHours();
    const minutos = ny.getMinutes();
    const horaDecimal = hora + minutos / 60;

    if (dia === 0 || dia === 6) return false; // Fin de semana
    return horaDecimal >= 9.5 && horaDecimal < 16; // 9:30 a 16:00
};

// Función principal que se ejecuta en segundo plano
export const actualizarRecomendaciones = async () => {
    console.log('🔄 Actualizando recomendaciones de The Wheel...');
    try {
        const broker = getBroker('alpaca');

        // 1. Obtener poder de compra de la cuenta
        const cuenta = await broker.obtenerCuenta();
        const poderCompra = Number(cuenta.buying_power) || 0;

        // 2. Obtener barras diarias (últimos 30 días para HV)
        const barras = await broker.obtenerBars({ symbols: TICKERS_BASE, timeframe: '1Day', limit: 30, dias: 40 });
        
        // 3. Obtener spots
        const spots = await broker.obtenerSpot(TICKERS_BASE);

        const candidatos = [];

        // 4. Evaluar cada ticker
        for (const ticker of TICKERS_BASE) {
            const spot = spots[ticker];
            const barrasTicker = barras[ticker];
            if (!spot || !barrasTicker) continue;

            const hv = calcularHV(barrasTicker, 20);
            if (!hv) continue;

            // Calcular colateral mínimo aproximado (strike ~ spot - 5%)
            const strikeAprox = Math.floor(spot * 0.95);
            const colateral = strikeAprox * 100;

            // Solo considerar si puedes pagar el colateral
            if (colateral > poderCompra) continue;

            candidatos.push({ ticker, spot, hv, strikeAprox, colateral });
        }

        // 5. Para los candidatos, obtener IV y Delta de sus Puts
        const recomendaciones = [];
        for (const c of candidatos.slice(0, 8)) { // Límite de 8 para no saturar
            try {
                const cadena = await broker.obtenerCadena(c.ticker, { tipo: 'put' });
                const snapshots = cadena?.snapshots || {};
                
                // Buscar el Put con Delta más cercano a -0.25 (o 0.25 en valor absoluto)
                let mejorPut = null;
                let mejorDeltaDist = Infinity;

                for (const [occ, snap] of Object.entries(snapshots)) {
                    let meta;
                    // Usamos leerOCC para extraer el strike y el tipo del símbolo OCC
                    try { meta = leerOCC(occ); } catch { continue; }
                    if (meta.tipo !== 'PUT') continue;

                    const delta = Math.abs(snap?.greeks?.delta || 0);
                    const iv = snap?.impliedVolatility;
                    const dist = Math.abs(delta - 0.25);
                    
                    if (dist < mejorDeltaDist && iv) {
                        mejorDeltaDist = dist;
                        mejorPut = { occ, delta, iv, strike: meta.strike };
                    }
                }

                if (mejorPut) {
                    const iv = mejorPut.iv;
                    const ivMayorQueHv = iv > c.hv;
                    const primaAnualizada = (mejorPut.strike * iv * 0.4); // Aproximación
                    const score = (iv - c.hv) * 100 + (primaAnualizada / c.colateral) * 100;

                    recomendaciones.push({
                        ticker: c.ticker,
                        spot: Number(c.spot.toFixed(2)),
                        strike_sugerido: mejorPut.strike,
                        colateral: c.colateral,
                        hv_20d: Number((c.hv * 100).toFixed(2)),
                        iv: Number((iv * 100).toFixed(2)),
                        delta: Number(mejorPut.delta.toFixed(4)),
                        score: Number(score.toFixed(2)),
                        motivo: ivMayorQueHv 
                            ? `IV (${(iv*100).toFixed(1)}%) > HV (${(c.hv*100).toFixed(1)}%) — Buena prima`
                            : `IV (${(iv*100).toFixed(1)}%) < HV (${(c.hv*100).toFixed(1)}%) — Prima baja`,
                        occ: mejorPut.occ
                    });
                }
            } catch (err) {
                // Si falla la cadena de un ticker, lo saltamos
                continue;
            }
        }

        // 6. Ordenar por score descendente y tomar los 5 mejores
        recomendaciones.sort((a, b) => b.score - a.score);
        const top5 = recomendaciones.slice(0, 5);

        // 7. Actualizar caché
        cache = {
            actualizado_en: new Date().toISOString(),
            mercado_abierto: esMercadoAbierto(),
            wheel: top5,
            poder_compra: poderCompra,
            error: null
        };

        console.log(`✅ Recomendaciones actualizadas. ${top5.length} empresas encontradas.`);
    } catch (error) {
        console.error('❌ Error al actualizar recomendaciones:', error.message);
        cache.error = error.message;
    }
};

// Obtener recomendaciones desde caché
export const obtenerRecomendaciones = () => {
    if (!cache.actualizado_en) {
        // Si nunca se ha ejecutado, forzar una actualización inmediata
        actualizarRecomendaciones(); 
        return {
            actualizado_en: new Date().toISOString(),
            mercado_abierto: esMercadoAbierto(),
            wheel: [],
            mensaje: 'Las recomendaciones se están calculando por primera vez. Intenta de nuevo en 10 segundos.',
            calculando: true
        };
    }
    return cache;
};

// Iniciar el ciclo de actualización (cada 5 minutos)
export const iniciarActualizacionesAutomaticas = () => {
    // Primera ejecución inmediata
    actualizarRecomendaciones();
    // Actualizar cada 5 minutos
    setInterval(actualizarRecomendaciones, 5 * 60 * 1000);
    console.log('⏰ Servicio de recomendaciones iniciado (cada 5 minutos).');
};
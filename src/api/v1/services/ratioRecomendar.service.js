export const recomendarRatio = async (datos) => {
    const { universo, spots, barras, poder_compra } = datos;
    const recomendaciones = [];

    for (const ticker of universo) {
        const spot = spots[ticker];
        const barrasTicker = barras[ticker];
        if (!spot || !barrasTicker || barrasTicker.length < 20) continue;

        // Para un Ratio Backspread, nos importa la alta volatilidad
        const cierres = barrasTicker.slice(-21).map(b => b.c);
        const retornos = [];
        for (let i = 1; i < cierres.length; i++) {
            retornos.push(Math.log(cierres[i] / cierres[i - 1]));
        }
        const media = retornos.reduce((a, b) => a + b, 0) / retornos.length;
        const varianza = retornos.reduce((a, b) => a + Math.pow(b - media, 2), 0) / (retornos.length - 1);
        const hv = Math.sqrt(varianza * 252);

        // Filtramos solo las que tengan volatilidad mayor al 20% (buenas para este tipo de spread)
        if (hv < 0.20) continue;

        recomendaciones.push({
            ticker,
            spot: Number(spot.toFixed(2)),
            hv_20d: Number((hv * 100).toFixed(2)),
            strike_compra: Math.floor(spot * 1.05), // Compra 5% arriba
            strike_venta: Math.floor(spot),         // Vende al precio actual
            motivo: `Alta volatilidad histórica (${(hv * 100).toFixed(1)}%). Ideal para Backspread de CALLs.`,
            body_para_guardar: {
                ticker: ticker,
                variante: "BACKSPREAD",
                tipo: "CALL",
                k1: Math.floor(spot),
                k2: Math.floor(spot * 1.05),
                mercado: { precio_subyacente: spot, volatilidad: hv, tasa_libre_riesgo: 0.05 }
            }
        });
    }

    recomendaciones.sort((a, b) => b.hv_20d - a.hv_20d);
    return {
        criterio: "Alta volatilidad histórica para spreads de volatilidad",
        empresas: recomendaciones.slice(0, 5),
        descartadas: []
    };
};
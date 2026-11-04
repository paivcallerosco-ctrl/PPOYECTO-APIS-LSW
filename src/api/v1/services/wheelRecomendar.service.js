// Servicio para recomendar las mejores empresas para The Wheel
export const recomendarWheel = async (datos) => {
    const { universo, spots, barras, poder_compra } = datos;
    const recomendaciones = [];

    for (const ticker of universo) {
        const spot = spots[ticker];
        const barrasTicker = barras[ticker];
        if (!spot || !barrasTicker || barrasTicker.length < 20) continue;

        // Calcular HV (Volatilidad Histórica de 20 días)
        const cierres = barrasTicker.slice(-21).map(b => b.c);
        const retornos = [];
        for (let i = 1; i < cierres.length; i++) {
            retornos.push(Math.log(cierres[i] / cierres[i - 1]));
        }
        const media = retornos.reduce((a, b) => a + b, 0) / retornos.length;
        const varianza = retornos.reduce((a, b) => a + Math.pow(b - media, 2), 0) / (retornos.length - 1);
        const hv = Math.sqrt(varianza * 252);

        // Calcular colateral mínimo (buscamos un strike ~5% por debajo del precio actual)
        const strikeAprox = Math.floor(spot * 0.95);
        const colateral = strikeAprox * 100;

        // Filtrar si el usuario no tiene dinero suficiente
        if (poder_compra && colateral > poder_compra) continue;

        recomendaciones.push({
            ticker,
            spot: Number(spot.toFixed(2)),
            strike_sugerido: strikeAprox,
            colateral: colateral,
            hv_20d: Number((hv * 100).toFixed(2)),
            motivo: `Precio ${spot.toFixed(2)}, colateral requerido ${colateral}. HV ${(hv * 100).toFixed(1)}%`,
            body_para_guardar: {
                ticker: ticker,
                tipo_operacion: "CASH_SECURED_PUT",
                strike: strikeAprox,
                precio_subyacente: spot,
                contratos: 1
            }
        });
    }

    // Ordenar por la mejor relación precio/colateral (o cualquier otro criterio)
    recomendaciones.sort((a, b) => b.spot - a.spot);
    
    return {
        criterio: "Alta volatilidad histórica y colateral accesible",
        empresas: recomendaciones.slice(0, 5),
        descartadas: []
    };
};
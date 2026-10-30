import boom from '@hapi/boom';
import { analizarPosicion, curvaPL, escenarios, construirPiernasRatio } from '../quant/multipierna.js';
import { conMotor, redondear, formatearAnalisis, formatearPiernas } from './multipierna.service.js';

export const esObjeto = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

// primas de mercado opcionales: { k1, k2 } (por acción); lo que no venga se calcula con el F0
export const aplicarPrimas = (piernas, primas) => {
    if (primas === undefined || primas === null) return;
    if (!esObjeto(primas)) throw boom.badRequest('primas debe ser null o un objeto { k1, k2 }.');
    [['k1', 0], ['k2', 1]].forEach(([clave, i]) => {
        const valor = primas[clave];
        if (valor === undefined || valor === null) return;
        const n = Number(valor);
        if (valor === '' || !Number.isFinite(n) || n < 0) {
            throw boom.badRequest(`primas.${clave} debe ser un número mayor o igual a 0.`);
        }
        piernas[i].prima = n;
    });
};

// POST /estrategias/ratio-spread/analizar: calcula sin guardar
export const analizar = (body) => {
    if (!esObjeto(body)) throw boom.badRequest('El cuerpo debe ser un objeto JSON.');
    if (!esObjeto(body.mercado)) throw boom.badRequest('mercado debe ser un objeto.');

    let ticker;
    if (body.ticker !== undefined && body.ticker !== null) {
        ticker = String(body.ticker).trim().toUpperCase();
        if (!/^[A-Z0-9.\-]{1,10}$/.test(ticker)) throw boom.badRequest('ticker no es válido.');
    }

    return conMotor(() => {
        // 1) variante + tipo + K1 + K2 + ratio → patas (reglas de CLAUDE.md)
        const piernas = construirPiernasRatio({
            variante: body.variante,
            tipo: body.tipo,
            k1: body.k1,
            k2: body.k2,
            ratio: body.ratio === undefined ? undefined : body.ratio,
        });
        aplicarPrimas(piernas, body.primas);

        // 2) motor: primas de mercado si vienen, si no Black-Scholes (F0)
        const a = analizarPosicion(piernas, body.mercado);
        const m = body.mercado;

        return {
            ticker,
            variante: String(body.variante).trim().toUpperCase(),
            tipo_opcion: String(body.tipo).trim().toUpperCase(),
            ratio: { corto: piernas[0].cantidad, largo: piernas[1].cantidad },
            mercado: {
                precio_subyacente: Number(m.precio_subyacente),
                T: redondear(a.vencimiento_referencia.T, 6),
                tasa_libre_riesgo: Number(m.tasa_libre_riesgo),
                volatilidad: m.volatilidad === undefined ? undefined : Number(m.volatilidad),
                dividendos: m.dividendos === undefined || m.dividendos === null ? 0 : Number(m.dividendos),
            },
            piernas: formatearPiernas(a.piernas),
            analisis: formatearAnalisis(a),
            curva: curvaPL(piernas, m).map((c) => ({
                precio: redondear(c.precio, 2),
                pl_vencimiento: redondear(c.pl_vencimiento),
                pl_hoy: redondear(c.pl_hoy),
            })),
            escenarios: (() => {
                const e = escenarios(piernas, m);
                return {
                    precio: e.precio.map((x) => ({
                        cambio_precio: x.cambio_precio,
                        precio: redondear(x.precio, 2),
                        pl_vencimiento: redondear(x.pl_vencimiento),
                        pl_hoy: redondear(x.pl_hoy),
                    })),
                    volatilidad: e.volatilidad.map((x) => ({
                        cambio_volatilidad: x.cambio_volatilidad,
                        pl_vencimiento: redondear(x.pl_vencimiento),
                        pl_hoy: redondear(x.pl_hoy),
                    })),
                };
            })(),
            avisos: a.avisos,
        };
    });
};

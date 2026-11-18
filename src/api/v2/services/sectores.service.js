// =====================================================================================================
// ARCHIVO: services/sectores.service.js  →  SECTOR DE CADA EMPRESA (CÓDIGO SIC DE LA SEC)
// QUÉ HACE: averigua el sector (Tecnología, Salud...) de empresas que no están en la lista fija del mapa.
// POR QUÉ: Alpaca no da el sector; la SEC sí da el código SIC (Standard Industrial Classification) de cada empresa.
// =====================================================================================================
// Sector de cada empresa para el mapa del Mercado (Alpaca no lo da).
// Se saca del código de industria (SIC) con el que la empresa está registrada en la SEC:
//   1. company_tickers.json de la SEC → el CIK (número de registro) de cada ticker (una sola descarga).
//   2. data.sec.gov/submissions/CIK##########.json → su código SIC (ej. 3674 = semiconductores).
//   3. sectorDeSic() traduce el SIC a los mismos sectores del mapa (Tecnología, Salud, Financiero...).
// Un sector casi nunca cambia: se guarda en memoria y en Mongo (etiqueta "sectores_empresas") y se pide UNA vez.
// No hace esperar al mapa: regresa lo que ya sabe y busca los que faltan en segundo plano (el mapa los muestra en la
// siguiente actualización). Sin SEC_USER_AGENT en el .env no se busca nada y las empresas nuevas van a "Otros".
import mongoose from 'mongoose';
import Etiqueta from '../models/Etiqueta.js';
import config from '../../../config/config.js';

export const SECTOR_OTROS = 'Otros';
const CLAVE_ETIQUETA = 'sectores_empresas';
// PAUSA_MS = 150 ms entre consultas ≈ 6.6 por segundo, debajo del límite de 10/s de la SEC.
// REINTENTO_MS = 30 × 60 × 1000 = 30 minutos [Equipo]: si la SEC falló, no se le vuelve a insistir antes.
const PAUSA_MS = 150;             // la SEC permite ~10 consultas por segundo; vamos más despacio
const REINTENTO_MS = 30 * 60 * 1000;

const conocidos = new Map();      // ticker → sector (lo encontrado; "Otros" también cuenta para no volver a pedirlo)
let cargadoDeMongo = false;
let enCurso = null;
let ultimoFallo = 0;
let mapaCik = null;

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const mongoListo = () => mongoose.connection.readyState === 1;

/** Código SIC de la SEC → sector del mapa. Rangos de la clasificación oficial SIC, agrupados como en el mapa. */
// sectorDeSic: traduce el código SIC (4 dígitos) a nuestros sectores. Los rangos salen de la tabla oficial SIC;
//   el orden importa: primero se revisan los casos especiales (ej. 2830-2836 farmacéuticas) y luego los rangos grandes.
//   EJEMPLO: NVIDIA tiene SIC 3674 (semiconductores) → no cae en 3570-3579 ni 3630-3639 → "< 3700" → Tecnología.
export const sectorDeSic = (valor) => {
    const s = Number(valor);
    if (!Number.isFinite(s) || s <= 0) return SECTOR_OTROS;
    if (s < 1000) return 'Consumo básico';                          // agricultura
    if ([1311, 1381, 1382, 1389].includes(s)) return 'Energía';      // petróleo y gas
    if (s < 1500) return 'Materiales';                               // minería
    if (s < 1800) return 'Industrial';                               // construcción
    if (s < 2200) return 'Consumo básico';                           // alimentos, bebidas, tabaco
    if (s < 2600) return 'Consumo cíclico';                          // ropa, muebles
    if (s < 2700) return 'Materiales';                               // papel
    if (s < 2800) return 'Comunicaciones';                           // editoriales
    if (s >= 2830 && s <= 2836) return 'Salud';                      // farmacéuticas y biotecnología
    if (s >= 2840 && s <= 2844) return 'Consumo básico';             // jabones y cosméticos
    if (s < 2900) return 'Materiales';                               // químicos
    if (s < 3000) return 'Energía';                                  // refinación
    if (s < 3400) return 'Materiales';                               // plásticos, vidrio, metales
    if (s >= 3570 && s <= 3579) return 'Tecnología';                 // computadoras
    if (s < 3600) return 'Industrial';                               // maquinaria
    if (s >= 3630 && s <= 3639) return 'Consumo cíclico';            // electrodomésticos
    if (s < 3700) return 'Tecnología';                               // electrónica y semiconductores
    if (s >= 3711 && s <= 3716) return 'Consumo cíclico';            // autos
    if (s < 3800) return 'Industrial';                               // aviones, trenes, barcos
    if (s >= 3840 && s <= 3851) return 'Salud';                      // equipo médico
    if (s < 3900) return 'Tecnología';                               // instrumentos
    if (s < 4000) return 'Consumo cíclico';                          // juguetes, joyería
    if (s < 4800) return 'Industrial';                               // transporte
    if (s < 4900) return 'Comunicaciones';                           // telecomunicaciones
    if (s < 5000) return 'Servicios públicos';                       // luz, gas, agua
    if (s === 5122) return 'Salud';                                  // mayoristas de medicinas
    if (s >= 5140 && s <= 5149) return 'Consumo básico';             // mayoristas de alimentos
    if (s < 5200) return 'Industrial';                               // otros mayoristas
    if (s >= 5400 && s <= 5499) return 'Consumo básico';             // supermercados
    if (s === 5912) return 'Salud';                                  // farmacias
    if (s < 6000) return 'Consumo cíclico';                          // tiendas y restaurantes
    if (s === 6798 || (s >= 6500 && s < 6600)) return 'Inmobiliario';// bienes raíces y REITs
    if (s < 6800) return 'Financiero';                               // bancos, seguros, inversión
    if (s < 7300) return 'Consumo cíclico';                          // hoteles y servicios personales
    if (s >= 7370 && s <= 7379) return 'Tecnología';                 // software y servicios de cómputo
    if (s >= 7800 && s < 8000) return 'Comunicaciones';              // entretenimiento
    if (s >= 8000 && s < 8100) return 'Salud';                       // hospitales y servicios de salud
    if (s < 9000) return 'Industrial';                               // otros servicios
    return SECTOR_OTROS;                                             // sin clasificar (ej. 9995)
};

const pedirSec = async (url) => {
    const res = await fetch(url, {
        headers: { 'User-Agent': String(process.env.SEC_USER_AGENT).trim(), Accept: 'application/json' },
        signal: AbortSignal.timeout(config.ALPACA_TIMEOUT_MS),
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`la SEC respondió HTTP ${res.status}`);
    return res.json();
};

// cikDe: ticker → CIK (número de registro de la SEC, siempre con 10 dígitos: padStart(10, '0')).
const cikDe = async (ticker) => {
    if (!mapaCik) {
        const data = await pedirSec('https://www.sec.gov/files/company_tickers.json');
        mapaCik = new Map(Object.values(data ?? {}).map((e) => [String(e.ticker).toUpperCase(), String(e.cik_str).padStart(10, '0')]));
    }
    return mapaCik.get(ticker.replace('.', '-')) ?? mapaCik.get(ticker) ?? null;
};

const cargarDeMongo = async () => {
    if (cargadoDeMongo || !mongoListo()) return;
    cargadoDeMongo = true;
    try {
        const e = await Etiqueta.findOne({ clave: CLAVE_ETIQUETA }).lean();
        for (const [t, s] of Object.entries(e?.valor ?? {})) if (!conocidos.has(t)) conocidos.set(t, String(s));
    } catch { /* sin Mongo: solo memoria */ }
};

const guardarEnMongo = async () => {
    if (!mongoListo()) return;
    try {
        await Etiqueta.findOneAndUpdate(
            { clave: CLAVE_ETIQUETA },
            { $set: { valor: Object.fromEntries(conocidos), descripcion: 'Sector de cada empresa del mapa (código SIC de la SEC). Se llena solo.' } },
            { upsert: true }
        );
    } catch (error) {
        console.warn(`sectores: no se pudieron guardar en Mongo: ${error.message}`);
    }
};

// Busca en la SEC, una por una, las empresas que faltan
// buscarFaltantes: corre en SEGUNDO PLANO (nadie espera): una empresa a la vez, con pausa, y al final guarda todo en Mongo.
const buscarFaltantes = (tickers) => {
    if (enCurso || !String(process.env.SEC_USER_AGENT ?? '').trim() || Date.now() - ultimoFallo < REINTENTO_MS) return;
    enCurso = (async () => {
        try {
            for (const t of tickers) {
                if (conocidos.has(t)) continue;
                const cik = await cikDe(t);
                const info = cik ? await pedirSec(`https://data.sec.gov/submissions/CIK${cik}.json`) : null;
                conocidos.set(t, sectorDeSic(info?.sic));
                await dormir(PAUSA_MS);
            }
        } catch (error) {
            ultimoFallo = Date.now();
            console.warn(`sectores: no se pudo consultar la SEC, se reintenta en 30 min: ${error.message}`);
        } finally {
            await guardarEnMongo();
            enCurso = null;
        }
    })();
};

/**
 * Sector de cada ticker que ya se conoce: { TICKER: sector }. Los que falten se buscan en segundo plano.
 */
// sectoresDe: regresa YA los sectores conocidos; los que faltan se buscan después y aparecen en la siguiente actualización del mapa.
export const sectoresDe = async (tickers) => {
    await cargarDeMongo();
    const faltan = tickers.filter((t) => !conocidos.has(t));
    if (faltan.length) buscarFaltantes(faltan);
    return Object.fromEntries(tickers.filter((t) => conocidos.has(t)).map((t) => [t, conocidos.get(t)]));
};

// Solo para las pruebas
export const reiniciarSectores = () => { conocidos.clear(); cargadoDeMongo = false; enCurso = null; ultimoFallo = 0; mapaCik = null; };

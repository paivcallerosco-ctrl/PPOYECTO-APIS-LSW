// FIC: Datos reales de UNA empresa pedidos con un broker que NO es el activo (por ejemplo Webull cuando la app está en
// Alpaca). Los usa la tabla "Estrategias de…" de Mercado para calificar con los cores la columna del otro broker con
// SUS propios datos (los mismos que usará el Screener cuando se cambie a ese broker). Usa la misma descarga que el
// almacén principal (useMercado → descargar) pero en una caché aparte, para no mezclar precios de dos brokers.
// Caché de 10 minutos por broker y empresa; solo se pide la empresa elegida en la tabla (una a la vez).
// FIC: Market data for one ticker from a non-active broker (separate 10-min cache), used to grade the other column.
import { useEffect, useState } from 'react';
import type { DatosReales } from '../lib/analisis';
import { getCadena } from '../services/screenerApi';
import { descargar, type EstadoMercado } from './useMercado';

const TTL_MS = 10 * 60 * 1000;
const CARGANDO: EstadoMercado = { datos: null, cargando: true, error: null };

const cache = new Map<string, { estado: EstadoMercado; hasta: number }>();
const cadenasPedidas = new Set<string>();
const oyentes = new Set<() => void>();
const avisar = () => oyentes.forEach((f) => f());

const fusionar = (clave: string, parcial: Partial<DatosReales>) => {
  const e = cache.get(clave);
  if (!e?.estado.datos) return;
  cache.set(clave, { ...e, estado: { ...e.estado, datos: { ...e.estado.datos, ...parcial } } });
  avisar();
};

const pedirBroker = (ticker: string, broker: string) => {
  const clave = `${broker}|${ticker}`;
  const e = cache.get(clave);
  if (e && (e.estado.cargando || e.hasta > Date.now())) return;
  cache.set(clave, { estado: CARGANDO, hasta: Infinity });
  avisar();
  descargar(ticker, broker)
    .then(({ datos, extras, detalleActividad }) => {
      cache.set(clave, { estado: { datos, cargando: false, error: null }, hasta: Date.now() + TTL_MS });
      Object.keys(datos.cadenas).forEach((v) => cadenasPedidas.add(`${clave}|${v}`));
      // Igual que useMercado: la luz no espera el detalle de operaciones de la actividad
      void extras.then((x) => { fusionar(clave, { ...x, cargandoExtras: false }); return detalleActividad; })
        .then((act) => { if (act) fusionar(clave, { actividad: act }); });
    })
    .catch((err: unknown) => {
      cache.set(clave, { estado: { datos: null, cargando: false, error: err instanceof Error ? err.message : 'sin respuesta' }, hasta: Date.now() + 60_000 });
    })
    .finally(avisar);
};

/** Cadena de un vencimiento que falte (por ejemplo, el que eligió el recomendador de ese broker). */
export const pedirCadenaBroker = (ticker: string, broker: string, vence: string) => {
  const clave = `${broker}|${ticker}`;
  if (cadenasPedidas.has(`${clave}|${vence}`)) return;
  cadenasPedidas.add(`${clave}|${vence}`);
  getCadena(ticker, vence, undefined, broker)
    .then((lista) => { const e = cache.get(clave); if (e?.estado.datos) fusionar(clave, { cadenas: { ...e.estado.datos.cadenas, [vence]: lista } }); })
    .catch(() => { const e = cache.get(clave); if (e?.estado.datos) fusionar(clave, { cadenas: { ...e.estado.datos.cadenas, [vence]: [] } }); });
};

/** Datos de una empresa con el broker indicado (null en broker = no pedir nada). */
export default function useMercadoBroker(ticker: string, broker: string | null): EstadoMercado {
  const [, setVersion] = useState(0);
  useEffect(() => {
    const f = () => setVersion((v) => v + 1);
    oyentes.add(f);
    return () => { oyentes.delete(f); };
  }, []);
  useEffect(() => { if (broker) pedirBroker(ticker, broker); }, [ticker, broker]);
  return broker ? cache.get(`${broker}|${ticker}`)?.estado ?? CARGANDO : CARGANDO;
}

// FIC: Velas intradía de la gráfica (5H, 1D, 1S). Caché en memoria de 2 minutos por empresa + temporalidad de Alpaca:
// 5H y 1D comparten la misma petición (velas de 5 min) y cambiar de botón no vuelve a pedir nada.
// Solo se piden cuando la persona elige una temporalidad corta (la vista diaria no las necesita).
// FIC: Intraday bars hook with a 2-minute shared cache.
import { useEffect, useState } from 'react';
import { CONFIG_CORTA, type TemporalidadCorta, type VelaIntradia } from '../lib/intradia';
import { getBarrasIntradia } from '../services/screenerApi';

const TTL_MS = 2 * 60 * 1000;
const cache = new Map<string, { hasta: number; promesa: Promise<VelaIntradia[]> }>();

const cargar = (ticker: string, temp: TemporalidadCorta) => {
  const { timeframe, limite } = CONFIG_CORTA[temp];
  const clave = `${ticker}|${timeframe}`;
  const e = cache.get(clave);
  if (e && e.hasta > Date.now()) return e.promesa;
  const promesa = getBarrasIntradia(ticker, timeframe, limite);
  cache.set(clave, { hasta: Date.now() + TTL_MS, promesa });
  // Un error no se queda en caché: el siguiente clic vuelve a intentar
  promesa.catch(() => cache.delete(clave));
  return promesa;
};

export interface EstadoIntradia { barras: VelaIntradia[] | null; cargando: boolean; error: string | null }

export default function useIntradia(ticker: string, temp: TemporalidadCorta | null): EstadoIntradia {
  const [estado, setEstado] = useState<EstadoIntradia>({ barras: null, cargando: false, error: null });
  useEffect(() => {
    if (!temp) { setEstado({ barras: null, cargando: false, error: null }); return; }
    let vivo = true;
    setEstado({ barras: null, cargando: true, error: null });
    cargar(ticker, temp)
      .then((barras) => { if (vivo) setEstado({ barras, cargando: false, error: null }); })
      .catch((e: Error) => { if (vivo) setEstado({ barras: null, cargando: false, error: e.message }); });
    return () => { vivo = false; };
  }, [ticker, temp]);
  return estado;
}

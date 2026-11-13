// FIC: Velas y noticias REALES de una empresa (GET /mercado/barras y GET /noticias). Si la API no responde o no tiene
// datos, la gráfica se queda con los datos de demostración y se dice por qué.
// FIC: Real candles + news for a ticker; falls back to demo data with the reason.
import { useEffect, useState } from 'react';
import type { DatosReales } from '../lib/mockData';
import { getBarras, getNoticias, USAR_API } from '../services/screenerApi';

export interface EstadoMercado {
  datos: DatosReales | null;
  cargando: boolean;
  /** Por qué se ve la demo (null = datos reales o todavía cargando). */
  motivoDemo: string | null;
}

const memoria = new Map<string, DatosReales>();

export default function useMercado(ticker: string): EstadoMercado {
  const [estado, setEstado] = useState<EstadoMercado>({ datos: memoria.get(ticker) ?? null, cargando: USAR_API && !memoria.has(ticker), motivoDemo: USAR_API ? null : 'VITE_USAR_API=false' });

  useEffect(() => {
    if (!USAR_API) return;
    const guardado = memoria.get(ticker);
    if (guardado) { setEstado({ datos: guardado, cargando: false, motivoDemo: null }); return; }
    const ac = new AbortController();
    setEstado({ datos: null, cargando: true, motivoDemo: null });
    (async () => {
      try {
        const velas = await getBarras(ticker, 220, ac.signal);
        if (velas.length < 60) throw new Error(`solo hay ${velas.length} velas de ${ticker} (se necesitan 60)`);
        // Las noticias son opcionales: si fallan, la gráfica sale con velas reales y sin marcas de noticias
        const noticias = await getNoticias(ticker, ac.signal).catch(() => []);
        const datos = { velas, noticias };
        memoria.set(ticker, datos);
        setEstado({ datos, cargando: false, motivoDemo: null });
      } catch (e) {
        if ((e as Error).name === 'AbortError') return;
        setEstado({ datos: null, cargando: false, motivoDemo: (e as Error).message });
      }
    })();
    return () => ac.abort();
  }, [ticker]);

  return estado;
}

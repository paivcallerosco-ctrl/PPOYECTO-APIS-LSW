// FIC: Vencimientos reales de una empresa para el panel operativo (GET /cadenas-opciones/:ticker/vencimientos).
// Caché en memoria de 30 minutos por empresa: cambiar de estrategia o de fecha no vuelve a pedir la lista.
import { useEffect, useState } from 'react';
import type { VencimientoReal } from '../lib/vencimientosPanel';
import { getVencimientos } from '../services/screenerApi';

const TTL_MS = 30 * 60 * 1000;
const cache = new Map<string, { hasta: number; promesa: Promise<VencimientoReal[]> }>();

const cargar = (ticker: string) => {
  const e = cache.get(ticker);
  if (e && e.hasta > Date.now()) return e.promesa;
  const promesa = getVencimientos(ticker);
  cache.set(ticker, { hasta: Date.now() + TTL_MS, promesa });
  promesa.catch(() => cache.delete(ticker));
  return promesa;
};

export default function useVencimientos(ticker: string): { lista: VencimientoReal[] | null; error: string | null } {
  const [estado, setEstado] = useState<{ lista: VencimientoReal[] | null; error: string | null }>({ lista: null, error: null });
  useEffect(() => {
    let vivo = true;
    setEstado({ lista: null, error: null });
    cargar(ticker)
      .then((lista) => { if (vivo) setEstado({ lista, error: null }); })
      .catch((e: Error) => { if (vivo) setEstado({ lista: null, error: e.message }); });
    return () => { vivo = false; };
  }, [ticker]);
  return estado;
}

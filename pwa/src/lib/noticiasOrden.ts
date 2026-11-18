// Mantiene la fecha YYYY-MM-DD para el gráfico y ordena por el instante real de publicación.
import type { Noticia } from '../types/screener';

export const ordenarNoticias = <T extends Pick<Noticia, 'fecha' | 'publicada_en'>>(noticias: T[]): T[] =>
  [...noticias].sort((a, b) => (b.publicada_en || b.fecha).localeCompare(a.publicada_en || a.fecha));

export const fechaNoticia = (n: Pick<Noticia, 'fecha' | 'publicada_en'>): string => {
  if (!n.publicada_en) return n.fecha;
  const fecha = new Date(n.publicada_en);
  return Number.isNaN(fecha.getTime()) ? n.fecha : fecha.toLocaleString('es-MX', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    ...(n.publicada_en ? { hour: '2-digit', minute: '2-digit' } : {}),
  });
};

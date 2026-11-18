// FIC: Core de SOPORTES Y RESISTENCIAS: pivotes agrupados con tolerancia por ATR. No importa otro core
// (solo matemática compartida).
// FIC: Support/resistance core.
import type { Nivel, Vela } from '../types/screener';
import { atr } from './matematica';

// FIC: Soportes y resistencias: pivotes (ventana 3), agrupados si caen dentro de 0.6×ATR; la fuerza crece con los toques.
// FIC: S/R levels: pivots (window 3) clustered within 0.6×ATR; strength grows with touches.
export const nivelesSR = (velas: Vela[], ventana = 3): { soportes: Nivel[]; resistencias: Nivel[] } => {
  const tol = atr(velas) * 0.6;
  const spot = velas[velas.length - 1].c;
  const candidatos: number[] = [];
  for (let i = ventana; i < velas.length - ventana; i++) {
    const tramo = velas.slice(i - ventana, i + ventana + 1);
    if (tramo.every((v) => v.h <= velas[i].h)) candidatos.push(velas[i].h);
    if (tramo.every((v) => v.l >= velas[i].l)) candidatos.push(velas[i].l);
  }
  candidatos.sort((a, b) => a - b);
  const grupos: number[][] = [];
  for (const p of candidatos) {
    const g = grupos[grupos.length - 1];
    if (g && p - g[g.length - 1] <= tol) g.push(p);
    else grupos.push([p]);
  }
  const niveles = grupos
    .filter((g) => g.length >= 2)
    .map((g) => {
      const precio = g.reduce((a, b) => a + b, 0) / g.length;
      return { precio, toques: g.length, fuerza: Math.min(1, g.length / 5) };
    });
  const soportes = niveles
    .filter((n) => n.precio < spot)
    .sort((a, b) => b.precio - a.precio)
    .slice(0, 2)
    .map((n) => ({ ...n, tipo: 'SOPORTE' as const }));
  const resistencias = niveles
    .filter((n) => n.precio > spot)
    .sort((a, b) => a.precio - b.precio)
    .slice(0, 2)
    .map((n) => ({ ...n, tipo: 'RESISTENCIA' as const }));
  return { soportes, resistencias };
};


// =====================================================================================================
// ARCHIVO: pwa/src/lib/soportes.ts  →  CORE DE SOPORTES Y RESISTENCIAS
// -----------------------------------------------------------------------------------------------------
// EXPONE: ZAID · importancia 6. La calificación por estrategia está en lib/cores.ts → "CORE: Soportes y resistencias".
// QUÉ HACE: busca pisos (soportes, debajo del precio) y techos (resistencias, arriba del precio) donde el precio
// rebotó varias veces. Más toques = nivel más fuerte. Solo usa matemática compartida (atr); no importa otro core.
// EN PANTALLA: líneas punteadas S (verdes) y R (rojas) con "n toques"; en la bitácora salen como "vigente".
// CÓMO LEER LOS NÚMEROS: [Estándar] = valor de una fórmula conocida en finanzas (se puede citar);
// [Equipo] = regla que eligió el equipo (se puede ajustar sin romper nada).
// =====================================================================================================
import type { Nivel, Vela } from '../types/screener';
import { atr } from './matematica';

// FIC: Soportes y resistencias: pivotes (ventana 3), agrupados si caen dentro de 0.6×ATR; la fuerza crece con los toques.
// FIC: S/R levels: pivots (window 3) clustered within 0.6×ATR; strength grows with touches.
// nivelesSR: recibe las velas (analisis.ts le pasa las últimas 130 ≈ 6 meses) y regresa hasta 2 soportes y 2
// resistencias. Pasos:
//   1. Pivotes: una vela es pivote de máximo si su máximo es el más alto de las 3 velas antes y 3 después
//      (ventana = 3 [Equipo]); igual con el mínimo para pivote de mínimo.
//   2. Agrupa pivotes que estén a menos de 0.6 × ATR entre sí [Equipo]: si dos rebotes están a menos de "medio día
//      de movimiento", son el mismo nivel.
//   3. Solo cuenta como nivel un grupo con 2 toques o más; su precio es el promedio del grupo.
//   4. fuerza = toques ÷ 5, máximo 1 [Equipo]: 5 toques o más = nivel de fuerza completa.
export const nivelesSR = (velas: Vela[], ventana = 3): { soportes: Nivel[]; resistencias: Nivel[] } => {
  // tol = 0.6 × ATR [Equipo]: distancia máxima para considerar dos rebotes el mismo nivel.
  const tol = atr(velas) * 0.6;
  // spot = cierre de la última vela (precio de hoy): separa soportes (abajo) de resistencias (arriba).
  const spot = velas[velas.length - 1].c;
  const candidatos: number[] = [];
  // Recorre cada vela que tenga 3 velas a cada lado y revisa si es pivote de máximo y/o de mínimo.
  for (let i = ventana; i < velas.length - ventana; i++) {
    const tramo = velas.slice(i - ventana, i + ventana + 1);
    if (tramo.every((v) => v.h <= velas[i].h)) candidatos.push(velas[i].h);
    if (tramo.every((v) => v.l >= velas[i].l)) candidatos.push(velas[i].l);
  }
  // Ordena los pivotes de menor a mayor y los junta en grupos cuando están a menos de tol.
  candidatos.sort((a, b) => a - b);
  const grupos: number[][] = [];
  for (const p of candidatos) {
    const g = grupos[grupos.length - 1];
    if (g && p - g[g.length - 1] <= tol) g.push(p);
    else grupos.push([p]);
  }
  const niveles = grupos
    // Un nivel necesita al menos 2 toques; precio = promedio de los toques; fuerza = toques / 5 (máx. 1).
    .filter((g) => g.length >= 2)
    .map((g) => {
      const precio = g.reduce((a, b) => a + b, 0) / g.length;
      return { precio, toques: g.length, fuerza: Math.min(1, g.length / 5) };
    });
  // Soportes: niveles debajo del precio, del más cercano al más lejano; se quedan los 2 más cercanos.
  const soportes = niveles
    .filter((n) => n.precio < spot)
    .sort((a, b) => b.precio - a.precio)
    .slice(0, 2)
    .map((n) => ({ ...n, tipo: 'SOPORTE' as const }));
  // Resistencias: niveles arriba del precio, del más cercano al más lejano; se quedan los 2 más cercanos.
  const resistencias = niveles
    .filter((n) => n.precio > spot)
    .sort((a, b) => a.precio - b.precio)
    .slice(0, 2)
    .map((n) => ({ ...n, tipo: 'RESISTENCIA' as const }));
  return { soportes, resistencias };
};


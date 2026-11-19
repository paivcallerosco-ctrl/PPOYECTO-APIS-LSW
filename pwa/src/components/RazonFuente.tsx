// FIC: Una razón de actividad inusual con su FUENTE visible: etiqueta "Estándar" (definición o convención del mercado)
// o "Equipo" (calibración nuestra) y un ⓘ con la regla exacta (umbral y fórmula). El profesor pidió de dónde sale cada criterio.
// FIC: Unusual-activity reason with its visible source tag and rule tooltip.
import type { RazonDetalle } from '../types/screener';
import { etiquetaFuente } from '../lib/actividad';

export default function RazonFuente({ r }: { r: RazonDetalle }) {
  return (
    <span className="razon-fuente">
      {r.texto}{' '}
      <span className={`fuente fuente-${r.fuente}`} title={r.regla} aria-label={`Fuente: ${etiquetaFuente(r.fuente)}. ${r.regla}`} tabIndex={0}>
        {etiquetaFuente(r.fuente)} ⓘ
      </span>
    </span>
  );
}

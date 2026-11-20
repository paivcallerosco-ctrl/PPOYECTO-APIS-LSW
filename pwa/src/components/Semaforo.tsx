// FIC: Luz del semáforo de compatibilidad (verde / amarillo / rojo). Con `detalle` muestra el texto; en rojo el motivo
// va en rojo ("No cumple: …"). La regla está en lib/semaforo.ts.
// FIC: Traffic-light dot + optional reason text.
import type { Semaforo as S } from '../lib/semaforo';

const NOMBRE = { VERDE: 'verde', AMARILLO: 'amarillo', ROJO: 'rojo' } as const;

export default function Semaforo({ s, detalle = false }: { s: S | null; detalle?: boolean }) {
  if (!s) return null;
  const texto = `${s.titulo}: ${s.motivo}`;
  return (
    <span className={`semaforo luz-${s.luz}`} title={texto} role="img" aria-label={`Semáforo ${NOMBRE[s.luz]}. ${texto}`}>
      <i aria-hidden="true" />
      {detalle && <span className="semaforo-txt"><b>{s.titulo}</b>: {s.motivo}</span>}
    </span>
  );
}

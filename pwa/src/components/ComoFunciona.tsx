// FIC: Botón "¿Cómo funciona?" del contrato: abre una tarjeta con una pestaña por estrategia (Wheel, PMCC,
// Ratio/Backspread, Gamma Scalping), su diagrama de pago de ejemplo (SVG en línea) y 3 líneas: objetivo, cómo gana
// y riesgo principal. Es una referencia de libro (S = 100, IV 30%), no el contrato de la empresa abierta.
// FIC: "How does it work?" popover with a mini payoff diagram per strategy.
import { useEffect, useRef, useState } from 'react';
import type { StrategyId } from '../types/screener';
import { ESTRATEGIAS, colorEstrategia } from '../lib/strategies';
import { GUIAS, S0, curvaPayoff } from '../lib/guiaEstrategias';

const W = 260;
const H = 110;
const SESGO = { ALCISTA: 'Alcista', NEUTRAL: 'Neutral', VOLATILIDAD: 'Volatilidad' } as const;

function Diagrama({ id }: { id: StrategyId }) {
  const curva = curvaPayoff(GUIAS[id].piernas);
  const pls = curva.map((p) => p.pl);
  const lim = Math.max(Math.abs(Math.min(...pls)), Math.abs(Math.max(...pls))) * 1.1 || 1;
  const x = (S: number) => 6 + ((S - curva[0].S) / (curva[curva.length - 1].S - curva[0].S)) * (W - 12);
  const y = (pl: number) => H / 2 - (pl / lim) * (H / 2 - 8);
  const puntos = curva.map((p) => `${x(p.S).toFixed(1)},${y(p.pl).toFixed(1)}`).join(' ');
  const color = colorEstrategia(id);
  // Zona de ganancia (verde) y pérdida (rojo) bajo la curva
  const area = (signo: 1 | -1) => `M${x(curva[0].S)},${H / 2} ` + curva.map((p) => `L${x(p.S).toFixed(1)},${y(signo > 0 ? Math.max(0, p.pl) : Math.min(0, p.pl)).toFixed(1)}`).join(' ') + ` L${x(curva[curva.length - 1].S)},${H / 2}Z`;
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Diagrama de pago de ${GUIAS[id].ejemplo}`}>
      <path d={area(1)} fill="var(--up)" opacity={0.18} />
      <path d={area(-1)} fill="var(--down)" opacity={0.18} />
      <line x1={0} x2={W} y1={H / 2} y2={H / 2} stroke="var(--line)" />
      <line x1={x(S0)} x2={x(S0)} y1={4} y2={H - 4} stroke="var(--dim)" strokeDasharray="2 3" />
      <text x={x(S0) + 3} y={12} fontSize={9} fill="var(--dim)">hoy {S0}</text>
      <text x={4} y={H / 2 - 3} fontSize={9} fill="var(--dim)">0</text>
      <text x={W - 4} y={H - 3} fontSize={9} fill="var(--dim)" textAnchor="end">precio al vencer →</text>
      <polyline points={puntos} fill="none" stroke={color} strokeWidth={2} />
    </svg>
  );
}

export default function ComoFunciona({ inicial }: { inicial: StrategyId }) {
  const [abierto, setAbierto] = useState(false);
  const [id, setId] = useState<StrategyId>(inicial);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { setId(inicial); }, [inicial]);
  // Se cierra con Escape o con clic fuera de la tarjeta
  useEffect(() => {
    if (!abierto) return;
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') setAbierto(false); };
    const clic = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setAbierto(false); };
    document.addEventListener('keydown', tecla);
    document.addEventListener('mousedown', clic);
    return () => { document.removeEventListener('keydown', tecla); document.removeEventListener('mousedown', clic); };
  }, [abierto]);
  const g = GUIAS[id];
  return (
    <div className="como-funciona" ref={ref}>
      <button type="button" className="ghost" aria-expanded={abierto} aria-controls="como-funciona-tarjeta" onClick={() => setAbierto((v) => !v)}>¿Cómo funciona?</button>
      {abierto && (
        <div id="como-funciona-tarjeta" className="como-tarjeta panel" role="dialog" aria-label="Cómo funciona cada estrategia">
          <div className="como-tabs" role="tablist">
            {ESTRATEGIAS.map((e) => (
              <button key={e.id} type="button" role="tab" aria-selected={id === e.id} className={id === e.id ? 'on' : ''} onClick={() => setId(e.id)}>
                <i style={{ background: e.color }} />{e.corto}
              </button>
            ))}
          </div>
          <Diagrama id={id} />
          <p className="como-ej muted">{g.ejemplo} Referencia ilustrativa (S = 100, IV 30%), no es el contrato de esta empresa.</p>
          <p><b>Objetivo ({SESGO[g.sesgo]}):</b> {g.objetivo}</p>
          <p><b>Cómo gana:</b> {g.comoGana}</p>
          <p><b>Riesgo principal:</b> {g.riesgo}</p>
        </div>
      )}
    </div>
  );
}

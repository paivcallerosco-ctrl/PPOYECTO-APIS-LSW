// FIC: Panel de los 12 cores: activar/desactivar, peso editable, lectura de la empresa y de dónde sale el dato.
// Apagar un core lo quita del cálculo de compatibilidad y, si se dibuja, también de la gráfica.
// FIC: 12-core panel: toggle, editable weight, live reading and data source; toggling also hides its chart layer.
import type { CoreConfig, CoreLectura } from '../types/screener';
import { CORES, GRUPOS, QUORUM } from '../lib/cores';

interface Props {
  config: Record<string, CoreConfig>;
  lecturas: CoreLectura[];
  onCambiar: (id: string, c: CoreConfig) => void;
  onRestablecer: () => void;
}

const ETIQ = { API: 'API', PARCIAL: 'PARCIAL', PENDIENTE: 'PEND.' } as const;

export default function CoresPanel({ config, lecturas, onCambiar, onRestablecer }: Props) {
  const activos = CORES.filter((c) => config[c.id].activo && config[c.id].peso > 0);
  const suma = activos.reduce((s, c) => s + config[c.id].peso, 0);
  return (
    <aside className="panel cores" aria-label="Panel de cores">
      <div className="panel-h">
        <h2>Cores activos</h2>
        <span className="sp" />
        <span className="num muted" style={{ fontSize: 12 }}>{activos.length}/12 · Σ {suma}</span>
      </div>
      {(['GRAFICA', 'EMPRESA', 'OPCION'] as const).map((g) => (
        <div key={g}>
          <div className="grp">{GRUPOS[g]}</div>
          {CORES.filter((c) => c.grupo === g).map((c, k) => {
            const cfg = config[c.id];
            const idx = CORES.indexOf(c) + 1;
            return (
              <div className={`core ${cfg.activo ? '' : 'off'}`} key={c.id} title={c.descripcion}>
                <input type="checkbox" id={`core-${c.id}`} checked={cfg.activo} onChange={(e) => onCambiar(c.id, { ...cfg, activo: e.target.checked })} />
                <label htmlFor={`core-${c.id}`}>
                  <span className="num dim" style={{ fontSize: 11 }}>{String(idx).padStart(2, '0')}</span>
                  {c.color && <i className="dot" style={{ background: c.color }} />}
                  <span>{c.nombre}</span>
                </label>
                <input type="number" min={0} max={40} value={cfg.peso} aria-label={`Peso de ${c.nombre}`}
                  onChange={(e) => onCambiar(c.id, { ...cfg, peso: Math.max(0, Math.min(40, Number(e.target.value) || 0)) })} />
                <span className="rd">{lecturas.find((l) => l.id === c.id)?.lectura}</span>
                <span className="src" data-k={k}><span className={`st ${c.estadoApi}`}>{ETIQ[c.estadoApi]}</span>{c.fuente}</span>
              </div>
            );
          })}
        </div>
      ))}
      <div className="cores-f">
        {activos.length < QUORUM
          ? <span className="estado BLOQUEADA">Sin quórum: se necesitan {QUORUM} cores activos para recomendar (HOLD).</span>
          : <span>El peso es relativo: la compatibilidad se divide entre Σ pesos activos ({suma}).</span>}
        <span><span className="st API">API</span> ya existe en el backend · <span className="st PARCIAL">PARCIAL</span> solo en algunas estrategias · <span className="st PENDIENTE">PEND.</span> falta el endpoint</span>
        <button type="button" className="linkbtn" onClick={onRestablecer}>Restablecer cores y pesos</button>
      </div>
    </aside>
  );
}

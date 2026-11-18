// FIC: Panel de los cores: activar/desactivar, importancia editable (suman 100 = % de la calificación), su razón en
// un ⓘ, la lectura de la empresa y de dónde sale el dato.
// Apagar un core lo quita del cálculo de compatibilidad y, si se dibuja, también de la gráfica.
// FIC: 12-core panel: toggle, editable weight, live reading and data source; toggling also hides its chart layer.
import type { CoreConfig, CoreLectura } from '../types/screener';
import { CORES, GRUPOS } from '../lib/cores';

interface Props {
  config: Record<string, CoreConfig>;
  lecturas: CoreLectura[];
  onCambiar: (id: string, c: CoreConfig) => void;
  onRestablecer: () => void;
}

const Info = ({ texto }: { texto: string }) => (
  <span className="info" role="img" tabIndex={0} title={texto} aria-label={texto}>ⓘ</span>
);

export default function CoresPanel({ config, lecturas, onCambiar, onRestablecer }: Props) {
  const activos = CORES.filter((c) => config[c.id].activo && config[c.id].peso > 0);
  const suma = activos.reduce((s, c) => s + config[c.id].peso, 0);
  const pct = (x: number) => (suma ? Math.round((x / suma) * 100) : 0);
  return (
    <aside className="panel cores" aria-label="Panel de cores">
      <div className="panel-h">
        <h2>Cores activos</h2>
        <span className="sp" />
        <span className="num muted" style={{ fontSize: 12 }}>{activos.length}/{CORES.length} activos · Importancia total: {suma}</span>
      </div>
      {(['GRAFICA', 'EMPRESA', 'OPCION'] as const).map((g) => (
        <div key={g}>
          <div className="grp">
            {GRUPOS[g]} · {pct(CORES.filter((c) => c.grupo === g && config[c.id].activo).reduce((x, c) => x + config[c.id].peso, 0))}%
            {g === 'GRAFICA' && <span style={{ float: 'right', textTransform: 'none', letterSpacing: 0 }}>Importancia<Info texto="Qué tanto cuenta este core en la calificación. Todas suman 100, así que cada número es el % de la calificación." /></span>}
          </div>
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
                  <Info texto={`Importancia ${c.pesoBase}: ${c.razonPeso}`} />
                </label>
                <input type="number" min={0} max={40} value={cfg.peso} aria-label={`Importancia de ${c.nombre}`}
                  onChange={(e) => onCambiar(c.id, { ...cfg, peso: Math.max(0, Math.min(40, Number(e.target.value) || 0)) })} />
                <span className="rd">{lecturas.find((l) => l.id === c.id)?.lectura}</span>
                <span className="src" data-k={k}>{c.fuente}</span>
              </div>
            );
          })}
        </div>
      ))}
      <div className="cores-f">
        {activos.length === 0
          ? <span className="estado BLOQUEADA">Activa al menos un core para calificar.</span>
          : activos.length < 4
            ? <span className="estado VIGILAR">Estás calificando con {activos.length} core{activos.length > 1 ? 's' : ''}: el resultado depende solo de eso.</span>
          : <span>Cada core califica de 0 a 100; la calificación final es el promedio ponderado por su importancia. {suma === 100 ? 'Las importancias suman 100: cada número es el % que cuenta ese core.' : `Ahora suman ${suma} (cambiaste o apagaste alguno): cada core cuenta su importancia ÷ ${suma}.`}</span>}
        <button type="button" className="linkbtn" onClick={onRestablecer}>Restablecer cores y pesos</button>
      </div>
    </aside>
  );
}

// FIC: Panel de los cores: activar/desactivar, importancia editable (suman 100 = % de la calificación), su razón en
// un ⓘ, la lectura de la empresa y de dónde sale el dato.
// Dos controles por core, independientes: el CHECKBOX decide si el core entra en el cálculo de compatibilidad, y el
// OJITO decide si su capa se dibuja en la gráfica (solo los cores que tienen capa lo llevan).
// FIC: Core panel: the checkbox controls the score, the eye icon controls the chart layer (independent of each other).
import type { CoreConfig, CoreLectura } from '../types/screener';
import { CORES, GRUPOS } from '../lib/cores';

/** Cores que tienen una capa en la gráfica (y por eso llevan ojito). */
export const CORES_CON_OJO = ['sr', 'tendencia', 'indicadores', 'noticias', 'actividad', 'calendario'] as const;
export type CoreConOjo = (typeof CORES_CON_OJO)[number];
export const tieneOjo = (id: string): id is CoreConOjo => (CORES_CON_OJO as readonly string[]).includes(id);

interface Props {
  config: Record<string, CoreConfig>;
  /** Qué capas de core se dibujan en la gráfica (independiente de la calificación). */
  ojos: Record<CoreConOjo, boolean>;
  lecturas: CoreLectura[];
  onCambiar: (id: string, c: CoreConfig) => void;
  onOjo: (id: CoreConOjo) => void;
  onRestablecer: () => void;
}

const Ojo = ({ abierto }: { abierto: boolean }) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {abierto ? (
      <>
        <path d="M2.5 12C3.5 10 7 6 12 6s8.5 4 9.5 6c-1 2-4.5 6-9.5 6s-8.5-4-9.5-6z" />
        <circle cx="12" cy="12" r="3" />
      </>
    ) : (
      <>
        <path d="M3 3l18 18" />
        <path d="M10.6 6.1A9.8 9.8 0 0 1 12 6c5 0 8.5 4 9.5 6a12.6 12.6 0 0 1-2.6 3.4" />
        <path d="M6.6 6.7C4.4 8.1 2.9 10.3 2.5 12c1 2 4.5 6 9.5 6 1.5 0 2.8-.4 4-.9" />
        <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
      </>
    )}
  </svg>
);

const Info = ({ texto }: { texto: string }) => (
  <span className="info" role="img" tabIndex={0} title={texto} aria-label={texto}>ⓘ</span>
);

export default function CoresPanel({ config, ojos, lecturas, onCambiar, onOjo, onRestablecer }: Props) {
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
                {tieneOjo(c.id) && (
                  <button type="button" className={`ojo ${ojos[c.id] ? 'on' : ''}`} aria-pressed={ojos[c.id]} onClick={() => onOjo(c.id as CoreConOjo)}
                    title={ojos[c.id] ? 'Dibujado en la gráfica: clic para ocultarlo' : 'Oculto en la gráfica: clic para dibujarlo'}
                    aria-label={`${ojos[c.id] ? 'Ocultar' : 'Mostrar'} ${c.nombre} en la gráfica`}>
                    <Ojo abierto={ojos[c.id]} />
                  </button>
                )}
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


import { useCallback, useEffect, useState } from 'react';
import {
  analizarBackspread,
  crearBackspread,
  listarBackspreads,
  actualizarBackspread,
  eliminarBackspread,
  type BackspreadInput,
  type BackspreadRegistro,
  type ResultadoAnalisisBackspread,
  type TipoBackspread,
} from '../services/backspreadApi';

const FORMULARIO_INICIAL = {
  ticker: 'AAPL',
  tipo: 'CALL' as TipoBackspread,
  k1: '100',
  k2: '110',
  primaK1: '8',
  primaK2: '3',
  precio: '105',
  tiempo: '0.5',
  tasa: '0.05',
  volatilidad: '0.25',
  dividendos: '0',
};

type Formulario = typeof FORMULARIO_INICIAL;

const moneda = (valor: number) =>
  valor.toLocaleString('es-MX', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 2,
  });


export default function BackspreadPage() {
  const [formulario, setFormulario] =
    useState<Formulario>({ ...FORMULARIO_INICIAL });

  const [resultado, setResultado] =
    useState<ResultadoAnalisisBackspread | null>(null);

  const [registros, setRegistros] = useState<BackspreadRegistro[]>([]);
  const [registroEditando, setRegistroEditando] =
    useState<string | null>(null);

  const [cargando, setCargando] = useState(false);
  const [analizando, setAnalizando] = useState(false);
  const [guardando, setGuardando] = useState(false);

  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');

  const cambiarCampo = (
    campo: keyof Formulario,
    valor: string
  ) => {
    setFormulario((actual) => ({
      ...actual,
      [campo]: valor,
    }));
  };

  const construirEntrada = (): BackspreadInput => {
    const entrada: BackspreadInput = {
      ticker: formulario.ticker.trim().toUpperCase(),
      tipo: formulario.tipo,
      k1: Number(formulario.k1),
      k2: Number(formulario.k2),
      primas: {
        k1: Number(formulario.primaK1),
        k2: Number(formulario.primaK2),
      },
      mercado: {
        precio_subyacente: Number(formulario.precio),
        T: Number(formulario.tiempo),
        tasa_libre_riesgo: Number(formulario.tasa),
        volatilidad: Number(formulario.volatilidad),
        dividendos: Number(formulario.dividendos),
      },
    };

    const valores = [
      entrada.k1,
      entrada.k2,
      entrada.primas.k1,
      entrada.primas.k2,
      entrada.mercado.precio_subyacente,
      entrada.mercado.T,
      entrada.mercado.tasa_libre_riesgo,
      entrada.mercado.volatilidad,
      entrada.mercado.dividendos ?? 0,
    ];

    if (!entrada.ticker) {
      throw new Error('Debes ingresar el ticker.');
    }

    if (valores.some((valor) => !Number.isFinite(valor))) {
      throw new Error('Todos los campos numéricos deben contener valores válidos.');
    }

    if (
      entrada.k1 <= 0 ||
      entrada.k2 <= 0 ||
      entrada.primas.k1 < 0 ||
      entrada.primas.k2 < 0 ||
      entrada.mercado.precio_subyacente <= 0 ||
      entrada.mercado.T <= 0 ||
      entrada.mercado.volatilidad <= 0
    ) {
      throw new Error('Revisa los valores: strikes, precio, tiempo y volatilidad deben ser positivos.');
    }

    if (entrada.tipo === 'CALL' && entrada.k1 >= entrada.k2) {
      throw new Error('Para CALL, K1 debe ser menor que K2.');
    }

    if (entrada.tipo === 'PUT' && entrada.k1 <= entrada.k2) {
      throw new Error('Para PUT, K1 debe ser mayor que K2.');
    }

    return entrada;
  };

  const cargarRegistros = useCallback(async () => {
    setCargando(true);

    try {
      const respuesta = await listarBackspreads({
        pagina: 1,
        limite: 50,
      });

      setRegistros(respuesta.backspreads ?? []);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No fue posible cargar el historial.'
      );
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    cargarRegistros();
  }, [cargarRegistros]);

  const analizar = async () => {
    setError('');
    setMensaje('');
    setAnalizando(true);

    try {
      const entrada = construirEntrada();
      const respuesta = await analizarBackspread(entrada);

      setResultado(respuesta);
      setMensaje('Análisis realizado correctamente.');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No fue posible realizar el análisis.'
      );
    } finally {
      setAnalizando(false);
    }
  };

  const guardar = async () => {
    setError('');
    setMensaje('');
    setGuardando(true);

    try {
      const entrada = construirEntrada();

      if (registroEditando) {
        await actualizarBackspread(registroEditando, entrada);
        setMensaje('Backspread actualizado correctamente.');
      } else {
        await crearBackspread(entrada);
        setMensaje('Backspread guardado correctamente.');
      }

      setRegistroEditando(null);
      await cargarRegistros();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No fue posible guardar el Backspread.'
      );
    } finally {
      setGuardando(false);
    }
  };

  const editar = (registro: BackspreadRegistro) => {
    setFormulario({
      ticker: registro.ticker,
      tipo: registro.tipo_opcion,
      k1: String(registro.k1),
      k2: String(registro.k2),
      primaK1: String(registro.primas.k1),
      primaK2: String(registro.primas.k2),
      precio: String(registro.mercado.precio_subyacente),
      tiempo: String(registro.mercado.T),
      tasa: String(registro.mercado.tasa_libre_riesgo),
      volatilidad: String(registro.mercado.volatilidad),
      dividendos: String(registro.mercado.dividendos ?? 0),
    });

    setRegistroEditando(registro._id);
    setResultado(null);
    setError('');
    setMensaje('Editando registro seleccionado.');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const cancelarEdicion = () => {
    setRegistroEditando(null);
    setFormulario({ ...FORMULARIO_INICIAL });
    setResultado(null);
    setMensaje('Edición cancelada.');
    setError('');
  };

  const eliminar = async (id: string) => {
    if (!window.confirm('¿Estás seguro de eliminar este Backspread?')) {
      return;
    }

    setError('');
    setMensaje('');

    try {
      await eliminarBackspread(id);

      if (registroEditando === id) {
        cancelarEdicion();
      }

      setMensaje('Registro eliminado correctamente.');
      await cargarRegistros();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No fue posible eliminar el registro.'
      );
    }
  };

  const limpiarFormulario = () => {
    setFormulario({ ...FORMULARIO_INICIAL });
    setRegistroEditando(null);
    setResultado(null);
    setError('');
    setMensaje('');
  };

  return (
    <main className="backspread-page">
      <section className="panel api">
        <div className="panel-h">
          <div>
            <h2>Backspread</h2>
            <p>
              Estrategia de opciones con proporción fija 1:2.
            </p>
          </div>
          <span className="seg">1 corta : 2 largas</span>
        </div>

        {error && (
          <div className="api-msg error" role="alert">
            {error}
          </div>
        )}

        {mensaje && (
          <div className="api-msg success" role="status">
            {mensaje}
          </div>
        )}

        <div className="backspread-form">
          <h3>Configuración de la estrategia</h3>

          <div className="bs-grid">
            <label>
              Ticker
              <input
                value={formulario.ticker}
                onChange={(e) => cambiarCampo('ticker', e.target.value)}
                placeholder="AAPL"
              />
            </label>

            <label>
              Tipo de opción
              <select
                value={formulario.tipo}
                onChange={(e) =>
                  cambiarCampo('tipo', e.target.value as TipoBackspread)
                }
              >
                <option value="CALL">CALL</option>
                <option value="PUT">PUT</option>
              </select>
            </label>

            <label>
              Strike K1 (opción corta)
              <input
                type="number"
                step="any"
                value={formulario.k1}
                onChange={(e) => cambiarCampo('k1', e.target.value)}
              />
            </label>

            <label>
              Strike K2 (opción larga)
              <input
                type="number"
                step="any"
                value={formulario.k2}
                onChange={(e) => cambiarCampo('k2', e.target.value)}
              />
            </label>

            <label>
              Prima K1
              <input
                type="number"
                min="0"
                step="any"
                value={formulario.primaK1}
                onChange={(e) => cambiarCampo('primaK1', e.target.value)}
              />
            </label>

            <label>
              Prima K2
              <input
                type="number"
                min="0"
                step="any"
                value={formulario.primaK2}
                onChange={(e) => cambiarCampo('primaK2', e.target.value)}
              />
            </label>
          </div>

          <h3>Datos del mercado</h3>

          <div className="bs-grid">
            <label>
              Precio del subyacente
              <input
                type="number"
                min="0"
                step="any"
                value={formulario.precio}
                onChange={(e) => cambiarCampo('precio', e.target.value)}
              />
            </label>

            <label>
              Tiempo hasta vencimiento (años)
              <input
                type="number"
                min="0"
                step="any"
                value={formulario.tiempo}
                onChange={(e) => cambiarCampo('tiempo', e.target.value)}
              />
            </label>

            <label>
              Tasa libre de riesgo
              <input
                type="number"
                step="any"
                value={formulario.tasa}
                onChange={(e) => cambiarCampo('tasa', e.target.value)}
              />
            </label>

            <label>
              Volatilidad
              <input
                type="number"
                min="0"
                step="any"
                value={formulario.volatilidad}
                onChange={(e) => cambiarCampo('volatilidad', e.target.value)}
              />
            </label>

            <label>
              Dividendos
              <input
                type="number"
                step="any"
                value={formulario.dividendos}
                onChange={(e) => cambiarCampo('dividendos', e.target.value)}
              />
            </label>
          </div>

          <p className="bs-hint">
            Ingresa tasas, volatilidad y dividendos en formato decimal.
            Por ejemplo: 0.05 equivale a 5%.
          </p>

          <div className="bs-actions">
            <button
              type="button"
              className="btn-primary"
              onClick={analizar}
              disabled={analizando || guardando}
            >
              {analizando ? 'Analizando...' : 'Analizar estrategia'}
            </button>

            <button
              type="button"
              className="btn-primary"
              onClick={guardar}
              disabled={guardando || analizando}
            >
              {guardando
                ? 'Guardando...'
                : registroEditando
                  ? 'Actualizar registro'
                  : 'Guardar estrategia'}
            </button>

            <button
              type="button"
              className="ghost"
              onClick={limpiarFormulario}
            >
              Limpiar
            </button>

            {registroEditando && (
              <button
                type="button"
                className="ghost"
                onClick={cancelarEdicion}
              >
                Cancelar edición
              </button>
            )}
          </div>
        </div>
      </section>

      {resultado && (
        <section className="panel api">
          <div className="panel-h">
            <div>
              <h2>Resultados del análisis</h2>
              <p>
                {resultado.ticker} · {resultado.tipo_opcion} Backspread
              </p>
            </div>
            <span className="seg">Ratio 1:2</span>
          </div>

          <div className="bs-results-grid">
            <article className="bs-result-card">
              <span>Precio subyacente</span>
              <strong>
                {moneda(resultado.mercado.precio_subyacente)}
              </strong>
            </article>

            <article className="bs-result-card">
              <span>Strike corto (K1)</span>
              <strong>{moneda(Number(resultado.piernas?.[0]?.['strike'] ?? formulario.k1))}</strong>
            </article>

            <article className="bs-result-card">
              <span>Strike largo (K2)</span>
              <strong>{moneda(Number(formulario.k2))}</strong>
            </article>

            <article className="bs-result-card">
              <span>Tipo de estrategia</span>
              <strong>{resultado.tipo_opcion}</strong>
            </article>
          </div>

          <h3>Curva de ganancias y pérdidas</h3>

          {resultado.curva?.length ? (
            <div className="scroll-x">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Precio al vencimiento</th>
                    <th>P/L al vencimiento</th>
                    <th>P/L actual</th>
                  </tr>
                </thead>
                <tbody>
                  {resultado.curva.map((punto, index) => (
                    <tr key={`${punto.precio}-${index}`}>
                      <td>{moneda(punto.precio)}</td>
                      <td className={punto.pl_vencimiento >= 0 ? 'bs-positive' : 'bs-negative'}>
                        {moneda(punto.pl_vencimiento)}
                      </td>
                      <td className={punto.pl_hoy >= 0 ? 'bs-positive' : 'bs-negative'}>
                        {moneda(punto.pl_hoy)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p>No hay puntos disponibles para mostrar la curva.</p>
          )}

          <h3>Detalle del análisis</h3>
          <pre className="bs-json">
            {JSON.stringify(resultado.analisis, null, 2)}
          </pre>

          <h3>Piernas de la estrategia</h3>
          <pre className="bs-json">
            {JSON.stringify(resultado.piernas, null, 2)}
          </pre>

          {resultado.avisos?.length > 0 && (
            <>
              <h3>Avisos</h3>
              <ul>
                {resultado.avisos.map((aviso, index) => (
                  <li key={index}>{String(aviso)}</li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}

      <section className="panel api">
        <div className="panel-h">
          <div>
            <h2>Historial de Backspread</h2>
            <p>Estrategias guardadas en la base de datos.</p>
          </div>

          <button
            type="button"
            className="ghost"
            onClick={cargarRegistros}
            disabled={cargando}
          >
            {cargando ? 'Cargando...' : 'Actualizar'}
          </button>
        </div>

        {registros.length === 0 ? (
          <p>
            {cargando
              ? 'Cargando registros...'
              : 'Todavía no hay estrategias Backspread guardadas.'}
          </p>
        ) : (
          <div className="scroll-x">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Ticker</th>
                  <th>Tipo</th>
                  <th>K1</th>
                  <th>K2</th>
                  <th>Prima K1</th>
                  <th>Prima K2</th>
                  <th>Precio</th>
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {registros.map((registro) => (
                  <tr key={registro._id}>
                    <td>{registro.ticker}</td>
                    <td>{registro.tipo_opcion}</td>
                    <td>{registro.k1}</td>
                    <td>{registro.k2}</td>
                    <td>{registro.primas.k1}</td>
                    <td>{registro.primas.k2}</td>
                    <td>
                      {moneda(registro.mercado.precio_subyacente)}
                    </td>
                    <td>
                      <div className="bs-actions">
                        <button
                          type="button"
                          className="ghost"
                          onClick={() => editar(registro)}
                        >
                          Editar
                        </button>
                        <button
                          type="button"
                          className="ghost"
                          onClick={() => eliminar(registro._id)}
                        >
                          Eliminar
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}

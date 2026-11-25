// FIC: Gráfica intradía (5H, 1D, 1S) en SVG puro con velas REALES de Alpaca. Eje X en horas:minutos (hora de Nueva York)
// y, en 1S, una línea con la fecha al empezar cada sesión. Es solo una vista: las señales, soportes y la operación
// sugerida se calculan con velas diarias y se ven en 3M / 6M.
// FIC: Pure-SVG intraday candlestick view (HH:MM axis, session separators).
import { useEffect, useRef, useState } from 'react';
import { avisoSesion, horaMinuto, marcasEje, partesNY, recortarIntradia, type TemporalidadCorta, type VelaIntradia } from '../lib/intradia';
import { n0, n2 } from '../lib/format';
import { detectarGaps, etiquetaGap } from '../lib/gaps';

interface Props { ticker: string; temp: TemporalidadCorta; barras: VelaIntradia[] }

const PAD_L = 8;
const PAD_R = 74;
const TOP = 26;
const PRICE_H = 330;
const VOL_H = 56;
const GAP = 6;
const AXIS_H = 22;
// Media móvil de 20 velas de la propia temporalidad (solo de referencia visual)
const VENTANA_MEDIA = 20;

const pasoBonito = (rango: number) => {
  const crudo = rango / 6;
  const pot = 10 ** Math.floor(Math.log10(crudo || 1));
  const m = crudo / pot;
  return (m < 1.5 ? 1 : m < 2.25 ? 2 : m < 3.5 ? 2.5 : m < 7 ? 5 : 10) * pot;
};

export default function IntradayChart({ ticker, temp, barras }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [ancho, setAncho] = useState(1100);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver((e) => setAncho(Math.max(320, Math.floor(e[0].contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const { velas, sesiones, ultimaSesion } = recortarIntradia(barras, temp);
  const aviso = avisoSesion(ultimaSesion);
  if (!velas.length) {
    return <div className="chart-wrap" ref={ref}><p className="muted" style={{ margin: 16, fontSize: 12.5 }}>{aviso ?? 'Sin velas intradía.'}</p></div>;
  }

  const plotW = ancho - PAD_L - PAD_R;
  const sw = plotW / velas.length;
  const x = (i: number) => PAD_L + (i + 0.5) * sw;
  let pMin = Math.min(...velas.map((v) => v.l));
  let pMax = Math.max(...velas.map((v) => v.h));
  // Margen arriba y abajo del precio; si hay gaps (se calculan abajo) se deja más espacio para sus etiquetas
  const hayGaps = detectarGaps(velas.map((v) => ({ fecha: v.t, o: v.o, h: v.h, l: v.l, c: v.c }))).length > 0;
  const pad = (pMax - pMin) * (hayGaps ? 0.14 : 0.06) || pMax * 0.002;
  pMin -= pad;
  pMax += pad;
  const y = (p: number) => TOP + ((pMax - p) / (pMax - pMin)) * PRICE_H;
  const yVol = TOP + PRICE_H + GAP;
  const yAxis = yVol + VOL_H;
  const alto = yAxis + AXIS_H;
  const xEje = ancho - PAD_R;
  const paso = pasoBonito(pMax - pMin);
  const ticks: number[] = [];
  for (let t = Math.ceil(pMin / paso) * paso; t <= pMax; t += paso) ticks.push(t);
  const vMax = Math.max(1, ...velas.map((v) => v.v));
  const marcas = marcasEje(velas, Math.max(4, Math.floor(plotW / 90)));
  // Gaps entre sesiones (≥ 2%, mismo criterio que la gráfica diaria): la primera vela del día contra el cierre anterior
  const gaps = detectarGaps(velas.map((v) => ({ fecha: v.t, o: v.o, h: v.h, l: v.l, c: v.c })))
    .filter((g) => partesNY(velas[g.idx].t).fecha !== partesNY(velas[g.idx - 1].t).fecha);
  const media = velas.map((_, i) => (i + 1 < VENTANA_MEDIA ? null : velas.slice(i + 1 - VENTANA_MEDIA, i + 1).reduce((s, v) => s + v.c, 0) / VENTANA_MEDIA));
  const puntosMedia = media.map((m, i) => (m == null ? null : `${x(i).toFixed(1)},${y(m).toFixed(1)}`)).filter(Boolean).join(' ');
  const ultima = velas[velas.length - 1];
  const hv = hover != null ? velas[hover] : null;

  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * ancho;
    const i = Math.floor((px - PAD_L) / sw);
    setHover(i >= 0 && i < velas.length ? i : null);
  };

  return (
    <div className="chart-wrap" ref={ref} onMouseLeave={() => setHover(null)}>
      <svg width={ancho} height={alto} viewBox={`0 0 ${ancho} ${alto}`} onMouseMove={onMove} role="img" aria-label={`Gráfica intradía ${temp} de ${ticker}`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD_L} x2={xEje} y1={y(t)} y2={y(t)} stroke="var(--line-soft)" />
            <text x={xEje + 8} y={y(t) + 4} fontSize={10.5} fill="var(--dim)">{n2(t)}</text>
          </g>
        ))}
        {marcas.map((m) => (
          <g key={`m${m.i}`}>
            <line x1={x(m.i) - sw / 2} x2={x(m.i) - sw / 2} y1={TOP} y2={yAxis} stroke={m.nuevaSesion ? 'var(--line)' : 'var(--line-soft)'} strokeDasharray={m.nuevaSesion ? '4 3' : undefined} />
            <text x={x(m.i) - sw / 2 + 3} y={yAxis + 15} fontSize={10.5} fontWeight={m.nuevaSesion ? 600 : 400} fill={m.nuevaSesion ? 'var(--text)' : 'var(--dim)'}>{m.texto}</text>
          </g>
        ))}
        <line x1={PAD_L} x2={xEje} y1={yVol - GAP / 2} y2={yVol - GAP / 2} stroke="var(--line)" />
        <line x1={PAD_L} x2={xEje} y1={yAxis} y2={yAxis} stroke="var(--line)" />
        <text x={PAD_L + 2} y={yVol + 10} fontSize={9.5} fill="var(--dim)">VOL</text>
        <text x={PAD_L + 2} y={16} fontSize={10} fill="var(--dim)">
          {sesiones.length > 1 ? `Sesiones ${sesiones[0]} a ${sesiones[sesiones.length - 1]}` : `Sesión ${sesiones[0]}`} · hora de Nueva York
        </text>
        {velas.map((v, i) => {
          const h = (v.v / vMax) * (VOL_H - 6);
          return <rect key={`v${v.t}`} x={x(i) - sw * 0.36} y={yAxis - h} width={Math.max(1, sw * 0.72)} height={h} fill={v.c >= v.o ? 'var(--up)' : 'var(--down)'} opacity={0.4} />;
        })}
        {velas.map((v, i) => {
          const c = v.c >= v.o ? 'var(--up)' : 'var(--down)';
          const bw = Math.max(1, sw * 0.62);
          const top = y(Math.max(v.o, v.c));
          return (
            <g key={v.t}>
              <line x1={x(i)} x2={x(i)} y1={y(v.h)} y2={y(v.l)} stroke={c} />
              <rect x={x(i) - bw / 2} y={top} width={bw} height={Math.max(1, y(Math.min(v.o, v.c)) - top)} fill={c} />
            </g>
          );
        })}
        {puntosMedia && <polyline points={puntosMedia} fill="none" stroke="var(--sma20)" strokeWidth={1.3} />}
        {/* gaps después de la media: la pastilla del texto queda encima de la línea amarilla */}
        {gaps.map((g) => {
          const alcista = g.tipo === 'ALCISTA';
          const color = alcista ? 'var(--up)' : 'var(--down)';
          const yA = y(Math.max(g.cierrePrevio, g.apertura));
          const yB = y(Math.min(g.cierrePrevio, g.apertura));
          // Etiqueta en una "pastilla" con fondo, FUERA de las velas: arriba del máximo de las velas vecinas en un gap
          // alcista y abajo del mínimo en uno bajista (si no cabe, se pasa al otro lado). Dos renglones:
          // "GAP ↑ +32.9%" y qué significa ("abrió arriba del cierre anterior · sigue abierto / ya se rellenó").
          const linea1 = etiquetaGap(g);
          const linea2 = `abrió ${alcista ? 'arriba' : 'abajo'} del cierre ant. · ${g.rellenado ? 'ya se rellenó' : 'sigue abierto'}`;
          const anchoTxt = Math.max(linea1.length * 6.4, linea2.length * 5.2) + 12; // ≈ ancho de letra de 10.5 y 8.5 px
          const altoTxt = 28;
          const tx = Math.min(Math.max(x(g.idx) - anchoTxt / 2, PAD_L + 2), xEje - anchoTxt - 2);
          // Todas las velas que quedan debajo de lo ancho de la pastilla (no solo la del gap)
          const debajo = velas.filter((_, i) => x(i) + sw / 2 >= tx && x(i) - sw / 2 <= tx + anchoTxt);
          const arriba = y(Math.max(...debajo.map((v) => v.h))) - 6 - altoTxt;
          const abajo = y(Math.min(...debajo.map((v) => v.l))) + 6;
          const cabeArriba = arriba >= 2;
          const cabeAbajo = abajo + altoTxt <= TOP + PRICE_H;
          const ty = alcista ? (cabeArriba ? arriba : cabeAbajo ? abajo : 2) : (cabeAbajo ? abajo : cabeArriba ? arriba : TOP + PRICE_H - altoTxt);
          return (
            <g key={`gap${g.idx}`}>
              <title>{`Gap ${alcista ? 'alcista' : 'bajista'}: cierre anterior ${n2(g.cierrePrevio)} → apertura ${n2(g.apertura)}. ${g.rellenado ? 'El precio ya regresó al cierre anterior (gap rellenado).' : 'El precio no ha regresado al cierre anterior (gap abierto).'}`}</title>
              <rect x={x(g.idx - 1)} y={yA} width={Math.max(4, x(g.idx) - x(g.idx - 1))} height={Math.max(2, yB - yA)} fill={color} opacity={0.25} stroke={color} strokeOpacity={0.6} />
              <rect x={tx} y={ty} width={anchoTxt} height={altoTxt} rx={4} fill="var(--bg)" opacity={0.92} stroke={color} strokeOpacity={0.7} />
              <text x={tx + anchoTxt / 2} y={ty + 12} textAnchor="middle" fontSize={10.5} fontWeight={700} letterSpacing={0.3} fill={color}>{linea1}</text>
              <text x={tx + anchoTxt / 2} y={ty + 23} textAnchor="middle" fontSize={8.5} fill="var(--muted)">{linea2}</text>
            </g>
          );
        })}
        <line x1={PAD_L} x2={xEje} y1={y(ultima.c)} y2={y(ultima.c)} stroke="var(--text-strong)" strokeDasharray="1 3" opacity={0.4} />
        <rect x={xEje + 7} y={y(ultima.c) - 8} width={PAD_R - 9} height={16} rx={2} fill="var(--text-strong)" />
        <text x={xEje + 11} y={y(ultima.c) + 4} fontSize={10.5} fontWeight={600} fill="#06090d">{n2(ultima.c)}</text>
        {hover != null && <line x1={x(hover)} x2={x(hover)} y1={TOP} y2={yAxis} stroke="var(--muted)" strokeDasharray="3 3" opacity={0.6} pointerEvents="none" />}
      </svg>
      {aviso && <p className="muted intradia-aviso" role="status">{aviso}</p>}
      {hv && (
        <div className="tip" style={{ left: hover! > velas.length / 2 ? 12 : undefined, right: hover! > velas.length / 2 ? undefined : PAD_R + 12, top: TOP + 8 }}>
          <h4>{partesNY(hv.t).fecha} · {horaMinuto(hv.t)} (NY)</h4>
          <div className="kv">
            <span className="muted">Apertura</span><span>{n2(hv.o)}</span>
            <span className="muted">Máximo</span><span>{n2(hv.h)}</span>
            <span className="muted">Mínimo</span><span>{n2(hv.l)}</span>
            <span className="muted">Cierre</span><span className={hv.c >= hv.o ? 'up' : 'down'}>{n2(hv.c)}</span>
            <span className="muted">Volumen (IEX)</span><span>{n0(hv.v)}</span>
            {media[hover!] != null && <><span className="muted">Media {VENTANA_MEDIA} velas</span><span>{n2(media[hover!]!)}</span></>}
          </div>
        </div>
      )}
    </div>
  );
}

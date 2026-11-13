// FIC: Gráfica de velas en SVG puro (sin librerías) con capas por core: soportes/resistencias, medias y cruces,
// institucionales (monto en M USD y fecha), noticias, calendario y la operación sugerida (entrada → salida).
// FIC: Pure-SVG candlestick chart with one layer per core plus the suggested trade (entry → exit).
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Analisis, Plan } from '../types/screener';
import { fechaCorta, fechaLarga, habilesEntre, iso, deIso, sumarDias, nombreMes } from '../lib/dates';
import { montoM, n0, n2 } from '../lib/format';

export type Capas = Record<'sr' | 'tendencia' | 'institucional' | 'noticias' | 'calendario' | 'operacion' | 'volumen', boolean>;
export interface Resaltado { tipo: 'inst' | 'news'; idx: number }

interface Props {
  a: Analisis;
  capas: Capas;
  rango: number;
  plan: Plan | null;
  colorPlan: string;
  resaltado: Resaltado | null;
  onResaltar: (r: Resaltado | null) => void;
}

const PAD_L = 8;
const PAD_R = 66;
const INST_H = 44;
const PRICE_H = 340;
const STRIP_H = 30;
const VOL_H = 56;
const AXIS_H = 22;
const GAP = 6;

const LETRA: Record<string, string> = { RESULTADOS: 'R', CALIFICACION: 'C', LEGAL: 'L', PRODUCTO: 'P', DIRECTIVOS: 'D', FUSIONES: 'F', MACRO: 'M' };
const CAL: Record<string, string> = { RESULTADOS: 'Resultados', FOMC: 'FOMC', OPEX: 'OpEx', EX_DIVIDENDO: 'Ex-div' };

const pasoBonito = (rango: number) => {
  const crudo = rango / 6;
  const pot = 10 ** Math.floor(Math.log10(crudo));
  const m = crudo / pot;
  return (m < 1.5 ? 1 : m < 2.25 ? 2 : m < 3.5 ? 2.5 : m < 7 ? 5 : 10) * pot;
};

const accionTxt = (p: Plan) => {
  const pr = p.piernas.find((x) => x.strike === p.strikePrincipal && x.tipo !== 'ACCION');
  if (!pr) return '';
  return `${pr.accion === 'COMPRA' ? 'Compra' : 'Vende'} ${pr.cantidad > 1 ? `${pr.cantidad} ` : ''}${pr.tipo.toLowerCase()} ${n2(pr.strike)}`;
};

export default function CandleChart({ a, capas, rango, plan, colorPlan, resaltado, onResaltar }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [ancho, setAncho] = useState(1100);
  const [hover, setHover] = useState<{ slot: number; x: number; y: number } | null>(null);
  const [tip, setTip] = useState<{ x: number; y: number; contenido: ReactNode } | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver((e) => setAncho(Math.max(320, Math.floor(e[0].contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const n = a.velas.length;
  const ini = Math.max(0, n - rango);
  const velas = a.velas.slice(ini);
  const ultima = velas[velas.length - 1].fecha;

  // FIC: Hábiles futuros hasta el vencimiento de la operación (mín. 15, máx. 50) para dibujar la salida.
  // FIC: Future business days up to the trade's expiry (15–50) so the exit can be drawn.
  const futuro = useMemo(() => {
    const finPlan = plan ? plan.fechaFin : ultima;
    const minimo = iso(sumarDias(deIso(ultima), 21));
    return habilesEntre(ultima, finPlan > minimo ? iso(sumarDias(deIso(finPlan), 4)) : minimo).slice(0, 50);
  }, [plan, ultima]);

  const slots = velas.length + futuro.length;
  const plotW = ancho - PAD_L - PAD_R;
  const sw = plotW / slots;
  const x = (slot: number) => PAD_L + (slot + 0.5) * sw;
  const slotDe = (fecha: string): number | null => {
    if (fecha <= ultima) {
      const k = velas.findIndex((v) => v.fecha >= fecha);
      return k < 0 ? null : k;
    }
    const k = futuro.findIndex((f) => f >= fecha);
    return k < 0 ? null : velas.length + k;
  };

  const yTop = INST_H;
  const yStrip = yTop + PRICE_H + GAP;
  const yVol = yStrip + STRIP_H + GAP;
  const yAxis = yVol + VOL_H;
  const alto = yAxis + AXIS_H;

  const strikes = plan && capas.operacion ? plan.piernas.filter((p) => p.tipo !== 'ACCION').map((p) => p.strike) : [];
  const bes = plan && capas.operacion ? plan.breakevens.filter((b) => b > a.spot * 0.7 && b < a.spot * 1.3) : [];
  const niveles = capas.sr ? [...a.soportes, ...a.resistencias].map((l) => l.precio) : [];
  const valores = [...velas.flatMap((v) => [v.h, v.l]), ...strikes, ...bes, ...niveles];
  let pMin = Math.min(...valores);
  let pMax = Math.max(...valores);
  const pad = (pMax - pMin) * 0.05;
  pMin -= pad;
  pMax += pad;
  const y = (p: number) => yTop + ((pMax - p) / (pMax - pMin)) * PRICE_H;
  const precioDeY = (py: number) => pMax - ((py - yTop) / PRICE_H) * (pMax - pMin);
  const paso = pasoBonito(pMax - pMin);
  const ticks: number[] = [];
  for (let t = Math.ceil(pMin / paso) * paso; t <= pMax; t += paso) ticks.push(t);
  const vMax = Math.max(...velas.map((v) => v.v));

  const meses = velas.map((v, i) => ({ i, f: v.fecha })).filter((v, k, arr) => k === 0 || nombreMes(v.f) !== nombreMes(arr[k - 1].f)).slice(1);
  const mesesFut = futuro.map((f, i) => ({ i: velas.length + i, f })).filter((v, k, arr) => (k === 0 ? nombreMes(v.f) !== nombreMes(ultima) : nombreMes(v.f) !== nombreMes(arr[k - 1].f)));

  const linea = (serie: (number | null)[]) =>
    serie.slice(ini).map((v, i) => (v == null ? null : `${x(i).toFixed(1)},${y(v).toFixed(1)}`)).filter(Boolean).join(' ');

  const xHoy = x(velas.length - 1);
  const mostrarTip = (e: React.MouseEvent, contenido: ReactNode) => {
    const r = ref.current!.getBoundingClientRect();
    setTip({ x: e.clientX - r.left, y: e.clientY - r.top, contenido });
  };

  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
    const px = e.clientX - r.left;
    const py = e.clientY - r.top;
    const slot = Math.floor((px - PAD_L) / sw);
    if (slot < 0 || slot >= slots || py < yTop || py > yAxis) setHover(null);
    else setHover({ slot, x: px, y: py });
  };

  const inst = a.institucional.filter((e) => e.idx >= ini);
  const noticias = a.noticias.filter((e) => e.idx >= ini);
  const cal = a.calendario.map((e) => ({ ...e, slot: slotDe(e.fecha) })).filter((e) => e.slot != null && e.slot >= velas.length);
  const cruces = a.cruces.filter((c) => c.idx >= ini);

  // operación
  let op: ReactNode = null;
  if (plan && capas.operacion) {
    const sE = slotDe(plan.fechaInicio) ?? velas.length - 1;
    const sS = slotDe(plan.fechaFin) ?? slots - 1;
    const xE = x(sE);
    const xS = x(sS);
    const precioE = sE < velas.length ? velas[sE].c : a.spot;
    const unicos = [...new Set(strikes)];
    const etiquetaE = `${accionTxt(plan)} · Δ ${Math.abs(plan.deltaPrincipal).toFixed(2)}`;
    const wE = Math.max(118, etiquetaE.length * 6.3 + 14);
    op = (
      <g>
        <rect x={xE} y={yTop} width={Math.max(0, xS - xE)} height={PRICE_H} fill="var(--down)" opacity={0.05} />
        {plan.zonasGanancia.map(([lo, hi], k) => {
          const y1 = y(Math.min(hi, pMax));
          const y2 = y(Math.max(lo, pMin));
          return y2 > y1 ? <rect key={k} x={xE} y={y1} width={Math.max(0, xS - xE)} height={y2 - y1} fill="var(--up)" opacity={0.11} /> : null;
        })}
        {bes.map((b) => (
          <g key={`be${b}`}>
            <line x1={xE} x2={xS} y1={y(b)} y2={y(b)} stroke="var(--amber)" strokeDasharray="2 3" strokeWidth={1.2} />
            <text x={xS + 4} y={y(b) - 3} fontSize={10} fill="var(--amber)">BE {n2(b)}</text>
          </g>
        ))}
        {unicos.map((k) => {
          const principal = k === plan.strikePrincipal;
          return (
            <g key={`k${k}`}>
              <line x1={xE} x2={xS} y1={y(k)} y2={y(k)} stroke={colorPlan} strokeWidth={principal ? 1.6 : 1} strokeDasharray={principal ? undefined : '5 4'} opacity={principal ? 1 : 0.75} />
              {!principal && <text x={xS + 4} y={y(k) + 12} fontSize={10} fill={colorPlan}>K {n2(k)}</text>}
            </g>
          );
        })}
        <line x1={xE} y1={y(precioE)} x2={xS} y2={y(plan.strikePrincipal)} stroke={colorPlan} strokeDasharray="1 4" strokeWidth={1.4} />
        {/* entrada */}
        <g onMouseEnter={(e) => mostrarTip(e, <><h4>ENTRADA · {fechaLarga(plan.fechaInicio)}</h4><p>{etiquetaE}</p><p className="muted">Precio de la acción {n2(precioE)}</p></>)} onMouseLeave={() => setTip(null)}>
          <circle cx={xE} cy={y(precioE)} r={6} fill={colorPlan} stroke="var(--bg)" strokeWidth={2} />
          <g transform={`translate(${Math.min(xE - wE / 2, ancho - PAD_R - wE)}, ${Math.max(yTop + 4, y(precioE) - 46)})`}>
            <rect width={wE} height={32} rx={2} fill="var(--panel)" stroke={colorPlan} />
            <text x={7} y={13} fontSize={10} fontWeight={600} fill={colorPlan}>ENTRADA · {fechaCorta(plan.fechaInicio)}</text>
            <text x={7} y={26} fontSize={10.5} fill="var(--text-strong)">{etiquetaE}</text>
          </g>
        </g>
        {/* salida */}
        <g onMouseEnter={(e) => mostrarTip(e, <><h4>SALIDA · {fechaLarga(plan.fechaFin)}</h4><p>Vence la pata principal, strike {n2(plan.strikePrincipal)} ({plan.dteFin} días). Cerrar, rolar o dejar asignar.</p></>)} onMouseLeave={() => setTip(null)}>
          <rect x={xS - 5} y={y(plan.strikePrincipal) - 5} width={10} height={10} fill="var(--bg)" stroke={colorPlan} strokeWidth={2} />
          <g transform={`translate(${Math.min(xS - 60, ancho - PAD_R - 116)}, ${Math.min(y(plan.strikePrincipal) + 10, yTop + PRICE_H - 34)})`}>
            <rect width={116} height={30} rx={2} fill="var(--panel)" stroke={colorPlan} />
            <text x={7} y={12.5} fontSize={10} fontWeight={600} fill={colorPlan}>SALIDA · {fechaCorta(plan.fechaFin)}</text>
            <text x={7} y={24.5} fontSize={10.5} fill="var(--text-strong)">K {n2(plan.strikePrincipal)} · {plan.dteFin} d</text>
          </g>
        </g>
      </g>
    );
  }

  const hv = hover && hover.slot < velas.length ? velas[hover.slot] : null;

  return (
    <div className="chart-wrap" ref={ref} onMouseLeave={() => { setHover(null); setTip(null); }}>
      <svg width={ancho} height={alto} viewBox={`0 0 ${ancho} ${alto}`} onMouseMove={onMove} role="img" aria-label={`Gráfica de velas de ${a.perfil.ticker}`}>
        {/* zona futura */}
        <rect x={xHoy + sw / 2} y={yTop} width={Math.max(0, ancho - PAD_R - xHoy - sw / 2)} height={yAxis - yTop} fill="#0e1218" />
        {/* rejilla */}
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD_L} x2={ancho - PAD_R} y1={y(t)} y2={y(t)} stroke="var(--line-soft)" />
            <text x={ancho - PAD_R + 6} y={y(t) + 4} fontSize={10.5} fill="var(--dim)">{n2(t)}</text>
          </g>
        ))}
        {[...meses, ...mesesFut].map((m) => (
          <g key={m.f}>
            <line x1={x(m.i) - sw / 2} x2={x(m.i) - sw / 2} y1={yTop} y2={yAxis} stroke="var(--line-soft)" />
            <text x={x(m.i) - sw / 2 + 4} y={yAxis + 15} fontSize={10.5} fill="var(--dim)">{nombreMes(m.f)}</text>
          </g>
        ))}
        <line x1={PAD_L} x2={ancho - PAD_R} y1={yStrip - GAP / 2} y2={yStrip - GAP / 2} stroke="var(--line)" />
        <line x1={PAD_L} x2={ancho - PAD_R} y1={yVol - GAP / 2} y2={yVol - GAP / 2} stroke="var(--line)" />
        <line x1={PAD_L} x2={ancho - PAD_R} y1={yAxis} y2={yAxis} stroke="var(--line)" />
        <text x={PAD_L + 2} y={yVol + 10} fontSize={9.5} fill="var(--dim)">VOL</text>

        {/* hoy */}
        <line x1={xHoy + sw / 2} x2={xHoy + sw / 2} y1={yTop - 6} y2={yAxis} stroke="var(--accent)" strokeDasharray="3 3" opacity={0.6} />
        <text x={xHoy + sw / 2 + 4} y={yTop - 8} fontSize={10} fill="var(--accent)">HOY</text>

        {/* noticias de alto impacto: línea vertical */}
        {capas.noticias && noticias.filter((e) => e.impacto === 'ALTO').map((e) => (
          <line key={`nl${e.idx}`} x1={x(e.idx - ini)} x2={x(e.idx - ini)} y1={yTop} y2={yStrip + STRIP_H} stroke="var(--news)" opacity={resaltado?.tipo === 'news' && resaltado.idx === e.idx ? 0.7 : 0.18} />
        ))}

        {/* soportes y resistencias */}
        {capas.sr && [...a.soportes, ...a.resistencias].map((l) => {
          const c = l.tipo === 'SOPORTE' ? 'var(--up)' : 'var(--down)';
          return (
            <g key={`${l.tipo}${l.precio}`}>
              <line x1={PAD_L} x2={ancho - PAD_R} y1={y(l.precio)} y2={y(l.precio)} stroke={c} strokeDasharray="6 4" strokeWidth={1 + l.fuerza} opacity={0.75} />
              <rect x={ancho - PAD_R + 1} y={y(l.precio) - 8} width={PAD_R - 2} height={16} fill={c} opacity={0.9} />
              <text x={ancho - PAD_R + 5} y={y(l.precio) + 4} fontSize={10.5} fontWeight={600} fill="#06090d">{l.tipo === 'SOPORTE' ? 'S' : 'R'} {n2(l.precio)}</text>
              <text x={PAD_L + 4} y={y(l.precio) - 4} fontSize={10} fill={c}>{l.tipo === 'SOPORTE' ? 'Soporte' : 'Resistencia'} · {l.toques} toques</text>
            </g>
          );
        })}

        {/* volumen */}
        {capas.volumen && velas.map((v, i) => {
          const h = (v.v / vMax) * (VOL_H - 6);
          return <rect key={`v${i}`} x={x(i) - sw * 0.36} y={yAxis - h} width={Math.max(1, sw * 0.72)} height={h} fill={v.c >= v.o ? 'var(--up)' : 'var(--down)'} opacity={0.4} />;
        })}

        {/* velas */}
        {velas.map((v, i) => {
          const c = v.c >= v.o ? 'var(--up)' : 'var(--down)';
          const bw = Math.max(1, sw * 0.62);
          const top = y(Math.max(v.o, v.c));
          return (
            <g key={v.fecha}>
              <line x1={x(i)} x2={x(i)} y1={y(v.h)} y2={y(v.l)} stroke={c} />
              <rect x={x(i) - bw / 2} y={top} width={bw} height={Math.max(1, y(Math.min(v.o, v.c)) - top)} fill={c} />
            </g>
          );
        })}

        {/* medias y cruces */}
        {capas.tendencia && (
          <g>
            <polyline points={linea(a.sma20)} fill="none" stroke="var(--sma20)" strokeWidth={1.4} />
            <polyline points={linea(a.sma50)} fill="none" stroke="var(--sma50)" strokeWidth={1.4} />
            {cruces.map((c) => {
              const cx = x(c.idx - ini);
              const compra = c.tipo === 'COMPRA';
              const yi = y(a.sma20[c.idx] ?? c.precio);
              const yt = compra ? y(a.velas[c.idx].l) + 14 : y(a.velas[c.idx].h) - 14;
              return (
                <g key={`c${c.idx}`} onMouseEnter={(e) => mostrarTip(e, <><h4>SEÑAL DE {c.tipo} · {fechaLarga(a.velas[c.idx].fecha)}</h4><p>{c.motivo}</p><p className="muted">Cierre {n2(a.velas[c.idx].c)}</p></>)} onMouseLeave={() => setTip(null)}>
                  <circle cx={cx} cy={yi} r={7} fill="none" stroke={compra ? 'var(--up)' : 'var(--down)'} strokeWidth={1.5} />
                  <path d={compra ? `M${cx},${yt - 6} l6,9 h-12z` : `M${cx},${yt + 6} l6,-9 h-12z`} fill={compra ? 'var(--up)' : 'var(--down)'} />
                  <text x={cx} y={compra ? yt + 15 : yt - 9} textAnchor="middle" fontSize={9.5} fontWeight={600} fill={compra ? 'var(--up)' : 'var(--down)'}>{compra ? 'COMPRA' : 'VENTA'}</text>
                </g>
              );
            })}
          </g>
        )}

        {/* institucionales */}
        {capas.institucional && inst.map((e, k) => {
          const cx = x(e.idx - ini);
          const fila = k % 2;
          const txt = `${e.lado === 'COMPRA' ? '▲' : '▼'} ${montoM(e.montoM)} · ${fechaCorta(e.fecha)}`;
          const w = txt.length * 6.1 + 12;
          const px = Math.min(Math.max(PAD_L, cx - w / 2), ancho - PAD_R - w);
          const py = 4 + fila * 19;
          const on = resaltado?.tipo === 'inst' && resaltado.idx === e.idx;
          return (
            <g key={`i${e.idx}`} style={{ cursor: 'default' }}
              onMouseEnter={(ev) => { onResaltar({ tipo: 'inst', idx: e.idx }); mostrarTip(ev, <><h4>{e.fuente.toUpperCase()} · {fechaLarga(e.fecha)}</h4><p><b className={e.lado === 'COMPRA' ? 'up' : 'down'}>{e.lado}</b> · {e.fondo} · <b className="num">{montoM(e.montoM)}</b></p><p className="muted">{e.detalle}</p></>); }}
              onMouseLeave={() => { onResaltar(null); setTip(null); }}>
              <line x1={cx} x2={cx} y1={py + 16} y2={y(a.velas[e.idx].h) - 3} stroke="var(--cyan)" strokeDasharray="2 3" opacity={on ? 1 : 0.55} />
              <rect x={px} y={py} width={w} height={16} rx={2} fill={on ? '#123038' : 'var(--panel)'} stroke="var(--cyan)" />
              <text x={px + 6} y={py + 11.5} fontSize={10} fill="var(--text-strong)">
                <tspan fill={e.lado === 'COMPRA' ? 'var(--up)' : 'var(--down)'}>{e.lado === 'COMPRA' ? '▲' : '▼'}</tspan>
                {txt.slice(1)}
              </text>
              <circle cx={cx} cy={y(a.velas[e.idx].h) - 3} r={2.5} fill="var(--cyan)" />
            </g>
          );
        })}

        {/* noticias */}
        {capas.noticias && noticias.map((e) => {
          const cx = x(e.idx - ini);
          const c = e.tono === 'POSITIVO' ? 'var(--up)' : e.tono === 'NEGATIVO' ? 'var(--down)' : 'var(--muted)';
          const on = resaltado?.tipo === 'news' && resaltado.idx === e.idx;
          return (
            <g key={`n${e.idx}`}
              onMouseEnter={(ev) => { onResaltar({ tipo: 'news', idx: e.idx }); mostrarTip(ev, <><h4>{e.tipo} · {fechaLarga(e.fecha)} · impacto {e.impacto.toLowerCase()}</h4><p>{e.titular}</p><p className="muted">{e.fuente} · tono {e.tono.toLowerCase()}</p></>); }}
              onMouseLeave={() => { onResaltar(null); setTip(null); }}>
              <rect x={cx - 7} y={yStrip + 8} width={14} height={14} rx={2} fill={on ? c : 'var(--panel)'} stroke={c} strokeWidth={e.impacto === 'ALTO' ? 2 : 1} />
              <text x={cx} y={yStrip + 18.5} textAnchor="middle" fontSize={9.5} fontWeight={700} fill={on ? '#06090d' : c}>{LETRA[e.tipo]}</text>
            </g>
          );
        })}

        {/* calendario futuro */}
        {capas.calendario && cal.map((e, k) => {
          const cx = x(e.slot!);
          const etiqueta = k === cal.length - 1 || x(cal[k + 1].slot!) - cx > CAL[e.tipo].length * 6 + 16;
          return (
            <g key={`${e.tipo}${e.fecha}`} onMouseEnter={(ev) => mostrarTip(ev, <><h4>{CAL[e.tipo].toUpperCase()} · {fechaLarga(e.fecha)}</h4><p>{e.etiqueta}</p></>)} onMouseLeave={() => setTip(null)}>
              <line x1={cx} x2={cx} y1={yTop} y2={yStrip + 8} stroke="var(--muted)" strokeDasharray="1 4" opacity={0.5} />
              <path d={`M${cx},${yStrip + 8} l6,7 l-6,7 l-6,-7z`} fill={e.tipo === 'RESULTADOS' ? 'var(--news)' : 'var(--panel-3)'} stroke="var(--muted)" />
              {etiqueta && <text x={cx + 9} y={yStrip + 19} fontSize={9.5} fill="var(--muted)">{CAL[e.tipo]}</text>}
            </g>
          );
        })}

        {op}

        {/* precio actual */}
        <line x1={PAD_L} x2={ancho - PAD_R} y1={y(a.spot)} y2={y(a.spot)} stroke="var(--text-strong)" strokeDasharray="1 3" opacity={0.35} />
        <rect x={ancho - PAD_R + 1} y={y(a.spot) - 8} width={PAD_R - 2} height={16} fill="var(--text-strong)" />
        <text x={ancho - PAD_R + 5} y={y(a.spot) + 4} fontSize={10.5} fontWeight={600} fill="#06090d">{n2(a.spot)}</text>

        {/* cruz del cursor */}
        {hover && !tip && (
          <g pointerEvents="none">
            <line x1={x(hover.slot)} x2={x(hover.slot)} y1={yTop} y2={yAxis} stroke="var(--muted)" strokeDasharray="3 3" opacity={0.6} />
            {hover.y <= yTop + PRICE_H && (
              <>
                <line x1={PAD_L} x2={ancho - PAD_R} y1={hover.y} y2={hover.y} stroke="var(--muted)" strokeDasharray="3 3" opacity={0.6} />
                <rect x={ancho - PAD_R + 1} y={hover.y - 8} width={PAD_R - 2} height={16} fill="#2b3442" />
                <text x={ancho - PAD_R + 5} y={hover.y + 4} fontSize={10.5} fill="var(--text-strong)">{n2(precioDeY(hover.y))}</text>
              </>
            )}
          </g>
        )}
      </svg>

      {hv && !tip && hover && (
        <div className="tip" style={{ left: hover.x + 186 > ancho ? hover.x - 182 : hover.x + 14, top: 50 }}>
          <h4>{fechaLarga(hv.fecha)}</h4>
          <div className="kv">
            <span className="muted">Apertura</span><span>{n2(hv.o)}</span>
            <span className="muted">Máximo</span><span>{n2(hv.h)}</span>
            <span className="muted">Mínimo</span><span>{n2(hv.l)}</span>
            <span className="muted">Cierre</span><span className={hv.c >= hv.o ? 'up' : 'down'}>{n2(hv.c)}</span>
            <span className="muted">Volumen</span><span>{n0(hv.v)}</span>
            {a.sma20[ini + hover.slot] != null && <><span className="muted">SMA20</span><span>{n2(a.sma20[ini + hover.slot]!)}</span></>}
            {a.sma50[ini + hover.slot] != null && <><span className="muted">SMA50</span><span>{n2(a.sma50[ini + hover.slot]!)}</span></>}
          </div>
        </div>
      )}
      {tip && (
        <div className="tip" style={{ left: tip.x + 300 > ancho ? tip.x - 290 : tip.x + 14, top: Math.max(4, tip.y - 10) }}>{tip.contenido}</div>
      )}
    </div>
  );
}

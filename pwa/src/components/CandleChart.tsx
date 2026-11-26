// FIC: Gráfica de velas en SVG puro (sin librerías) con capas por core: soportes/resistencias, medias y cruces,
// noticias, calendario y la operación sugerida (entrada → salida).
// Para que nada se encime: las etiquetas de precio del eje derecho se acomodan solas (con una línea guía al precio
// real), los nombres de los niveles van en la zona futura (sin velas), las noticias del mismo día se agrupan en una
// sola marca y las de días cercanos se escalonan en dos filas. ENTRADA y SALIDA van arriba de la gráfica y se pueden
// arrastrar con el mouse o el dedo; vuelven a su lugar al cambiar de empresa o de estrategia.
// FIC: Pure-SVG candlestick chart with collision-free labels and draggable entry/exit callouts.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Analisis, Confluencia, ContratoInusual, Cruce, EventoCalendario, Nivel, Noticia, Plan, SenalIndicador } from '../types/screener';
import type { Gap } from '../lib/gaps';
import { fechaCorta, fechaLarga, habilesEntre, iso, deIso, sumarDias, nombreMes } from '../lib/dates';
import { n0, n2 } from '../lib/format';
import { detalleRazones, etiquetaFuente, gapAplica } from '../lib/actividad';
import { VELAS_CONFIRMACION } from '../lib/matematica';
import type { ResultadoProyeccion } from './TablaProyeccion';
import { VELAS_PROYECCION } from '../lib/proyeccionVelas';
import { detectarGaps, etiquetaGap } from '../lib/gaps';

export type Capas = Record<'sr' | 'tendencia' | 'indicadores' | 'noticias' | 'actividad' | 'calendario' | 'operacion' | 'volumen' | 'etiquetas' | 'proyeccion' | 'gaps', boolean>;
/** Lo que la gráfica tiene dibujado en este momento (según los ojitos y el rango 3M/6M). La bitácora muestra exactamente esto. */
export interface Visibles {
  sr: Nivel[];
  cruces: Cruce[];
  senalesInd: SenalIndicador[];
  confluencias: Confluencia[];
  noticias: Noticia[];
  inusuales: ContratoInusual[];
  calendario: EventoCalendario[];
  /** Gaps ≥ 2% del rango visible (evento inusual de precio) */
  gaps: Gap[];
}
export interface Resaltado { tipo: 'news' | 'cruce' | 'indicador'; idx: number }

interface Props {
  a: Analisis;
  capas: Capas;
  rango: number;
  plan: Plan | null;
  colorPlan: string;
  resaltado: Resaltado | null;
  onResaltar: (r: Resaltado | null) => void;
  /** Avisa qué está dibujado, para que la bitácora muestre lo mismo */
  onVisibles?: (v: Visibles) => void;
  /** Velas de proyección S/R de las próximas 2 semanas (lib/proyeccionVelas.ts) */
  proyeccion?: ResultadoProyeccion | null;
}

const PAD_L = 8;
const PAD_R = 74;
const TOP_H = 44; // banda superior: aquí viven ENTRADA y SALIDA para no tapar velas
const PRICE_H = 340;
const STRIP_H = 32;
const VOL_H = 56;
const AXIS_H = 22;
const GAP = 6;
const TAG_H = 16;
const TAG_SEP = 17; // separación mínima entre etiquetas del eje derecho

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

/** Etiqueta del eje derecho: y0 = altura real del precio; y = altura ya acomodada para no encimarse. */
interface Etiqueta { clave: string; y0: number; y: number; texto: string; fondo: string; tinta: string; nombre?: string; ayuda: string }

/** Acomoda etiquetas de arriba hacia abajo con separación mínima y, si se salen por abajo, las regresa hacia arriba. */
const acomodar = (xs: Omit<Etiqueta, 'y'>[], min: number, max: number): Etiqueta[] => {
  const out = [...xs].sort((p, q) => p.y0 - q.y0).map((e) => ({ ...e, y: e.y0 }));
  for (let i = 0; i < out.length; i++) out[i].y = Math.max(out[i].y, min, i ? out[i - 1].y + TAG_SEP : min);
  for (let i = out.length - 1; i >= 0; i--) out[i].y = Math.min(out[i].y, max, i < out.length - 1 ? out[i + 1].y - TAG_SEP : max);
  return out;
};

type Arrastrable = 'entrada' | 'salida';
interface Desplazamiento { dx: number; dy: number }

export default function CandleChart({ a, capas, rango, plan, colorPlan, resaltado, onResaltar, onVisibles, proyeccion }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [ancho, setAncho] = useState(1100);
  const [hover, setHover] = useState<{ slot: number; x: number; y: number } | null>(null);
  const [tip, setTip] = useState<{ x: number; y: number; contenido: ReactNode } | null>(null);
  const [mover, setMover] = useState<Record<Arrastrable, Desplazamiento>>({ entrada: { dx: 0, dy: 0 }, salida: { dx: 0, dy: 0 } });
  const arrastre = useRef<{ id: Arrastrable; px: number; py: number; base: Desplazamiento } | null>(null);
  const [arrastrando, setArrastrando] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver((e) => setAncho(Math.max(320, Math.floor(e[0].contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Al cambiar de empresa, estrategia o fechas, ENTRADA y SALIDA vuelven a su lugar
  const clavePlan = `${a.perfil.ticker}|${plan?.estrategia ?? ''}|${plan?.fechaInicio ?? ''}|${plan?.fechaFin ?? ''}|${plan?.strikePrincipal ?? ''}`;
  useEffect(() => { setMover({ entrada: { dx: 0, dy: 0 }, salida: { dx: 0, dy: 0 } }); }, [clavePlan]);

  const n = a.velas.length;
  const ini = Math.max(0, n - rango);
  const velas = a.velas.slice(ini);
  const ultima = velas[velas.length - 1].fecha;

  // FIC: Hábiles futuros hasta el vencimiento de la operación (mín. 15, máx. 50) para dibujar la salida.
  // FIC: Future business days up to the trade's expiry (15–50) so the exit can be drawn.
  // Con las velas de proyección encendidas la zona futura se alarga: caben las 10 velas y, a su derecha, ~150 px
  // libres para los nombres de los niveles (así no se enciman). Despeje: (n − (10 + 1)) · ancho_slot ≥ 150 px.
  const proyActiva = capas.proyeccion && !!proyeccion?.velas.length;
  const futuro = useMemo(() => {
    const finPlan = plan ? plan.fechaFin : ultima;
    const minimo = iso(sumarDias(deIso(ultima), 21));
    const base = habilesEntre(ultima, finPlan > minimo ? iso(sumarDias(deIso(finPlan), 4)) : minimo).slice(0, 50);
    if (!proyActiva) return base;
    const libre = 150 / Math.max(300, ancho - PAD_L - PAD_R);
    const necesita = Math.ceil((VELAS_PROYECCION + 1 + libre * velas.length) / (1 - libre));
    return base.length >= necesita ? base : habilesEntre(ultima, iso(sumarDias(deIso(ultima), 140))).slice(0, necesita);
  }, [plan, ultima, proyActiva, ancho, velas.length]);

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

  const yTop = TOP_H;
  const yStrip = yTop + PRICE_H + GAP;
  const yVol = yStrip + STRIP_H + GAP;
  const yAxis = yVol + VOL_H;
  const alto = yAxis + AXIS_H;
  const xEje = ancho - PAD_R;

  const strikes = plan && capas.operacion ? plan.piernas.filter((p) => p.tipo !== 'ACCION').map((p) => p.strike) : [];
  const bes = plan && capas.operacion ? plan.breakevens.filter((b) => b > a.spot * 0.7 && b < a.spot * 1.3) : [];
  const niveles = capas.sr ? [...a.soportes, ...a.resistencias].map((l) => l.precio) : [];
  const proy = capas.proyeccion && proyeccion ? proyeccion.velas : [];
  // Velas que se dibujan: las del modelo ganador; si ganó uno sin tendencia, el escenario de tendencia (atenuado)
  const escenarioProy = capas.proyeccion && proyeccion?.escenario?.length ? proyeccion.escenario : null;
  const dibProy = escenarioProy ?? proy;
  const valores = [...velas.flatMap((v) => [v.h, v.l]), ...strikes, ...bes, ...niveles, ...proy.flatMap((v) => [v.h, v.l, v.bajo, v.alto]), ...(escenarioProy ?? []).flatMap((v) => [v.h, v.l])];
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
    if (arrastre.current) return;
    const r = ref.current!.getBoundingClientRect();
    setTip({ x: e.clientX - r.left, y: e.clientY - r.top, contenido });
  };

  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (arrastre.current) return;
    const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * ancho;
    const py = ((e.clientY - r.top) / r.height) * alto;
    const slot = Math.floor((px - PAD_L) / sw);
    if (slot < 0 || slot >= slots || py < yTop || py > yAxis) setHover(null);
    else setHover({ slot, x: px, y: py });
  };

  // ---------- arrastrar ENTRADA / SALIDA (mouse y touch con Pointer Events) ----------
  const escala = () => {
    const svg = ref.current?.querySelector('svg');
    const r = svg?.getBoundingClientRect();
    return r && r.width ? ancho / r.width : 1;
  };
  const empezar = (id: Arrastrable) => (e: React.PointerEvent<SVGGElement>) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    arrastre.current = { id, px: e.clientX, py: e.clientY, base: mover[id] };
    setArrastrando(true);
    setTip(null);
  };
  const arrastrar = (id: Arrastrable) => (e: React.PointerEvent<SVGGElement>) => {
    const d = arrastre.current;
    if (!d || d.id !== id) return;
    const k = escala();
    setMover((m) => ({ ...m, [id]: { dx: d.base.dx + (e.clientX - d.px) * k, dy: d.base.dy + (e.clientY - d.py) * k } }));
  };
  const soltar = (e: React.PointerEvent<SVGGElement>) => {
    if (!arrastre.current) return;
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* ya liberado */ }
    arrastre.current = null;
    setArrastrando(false);
  };
  const limitarCaja = (bx: number, by: number, w: number, h: number) => ({
    bx: Math.min(Math.max(PAD_L, bx), xEje - w - 2),
    by: Math.min(Math.max(2, by), yAxis - h - 2),
  });

  // ---------- noticias: una marca por día (con contador) y dos filas si quedan muy juntas ----------
  const noticias = a.noticias.filter((e) => e.idx >= ini);
  const marcas = useMemo(() => {
    const porDia = new Map<number, Noticia[]>();
    for (const e of noticias) porDia.set(e.idx, [...(porDia.get(e.idx) ?? []), e]);
    // Cada día ocupa una marca de 14 px; si no cabe ni en la fila de arriba ni en la de abajo, se junta con la marca
    // más cercana (el número dice cuántas noticias tiene y el tooltip las lista con su fecha).
    const grupos: { idx: number; lista: Noticia[]; cx: number; fila: number }[] = [];
    const ultimo: ({ cx: number; g: number } | null)[] = [null, null];
    for (const [idx, lista] of [...porDia.entries()].sort((p, q) => p[0] - q[0])) {
      const cx = x(idx - ini);
      const libre = [0, 1].find((f) => !ultimo[f] || cx - ultimo[f]!.cx >= 16);
      if (libre != null) {
        grupos.push({ idx, lista: [...lista], cx, fila: libre });
        ultimo[libre] = { cx, g: grupos.length - 1 };
      } else {
        const f = ultimo[0]!.cx >= ultimo[1]!.cx ? 0 : 1;
        grupos[ultimo[f]!.g].lista.push(...lista);
      }
    }
    return grupos.map((g) => {
      const peor = g.lista.some((e) => e.impacto === 'ALTO') ? 'ALTO' : g.lista.some((e) => e.impacto === 'MEDIO') ? 'MEDIO' : 'BAJO';
      const tono = g.lista.reduce((s, e) => s + (e.tono === 'POSITIVO' ? 1 : e.tono === 'NEGATIVO' ? -1 : 0), 0);
      return { ...g, peor, tono };
    });
  }, [noticias, ini, sw]); // eslint-disable-line react-hooks/exhaustive-deps

  const cal = a.calendario.map((e) => ({ ...e, slot: slotDe(e.fecha) })).filter((e) => e.slot != null && e.slot >= velas.length);
  // Actividad inusual de opciones: ▲ call / ▼ put en su strike y su vencimiento (los que caen dentro de la gráfica)
  const inusuales = capas.actividad && a.actividad
    ? a.actividad.inusuales.slice(0, 10)
      .map((c) => ({ ...c, slot: slotDe(c.vence) ?? slots - 1, despues: c.vence > (futuro[futuro.length - 1] ?? ultima) }))
      .filter((c) => c.strike >= pMin && c.strike <= pMax)
    : [];
  const cruces = a.cruces.filter((c) => c.idx >= ini);
  const senalesInd = a.senalesInd.filter((s) => s.idx >= ini);
  const confluenciasVis = a.confluencias.filter((k) => k.idx >= ini);

  // La bitácora recibe exactamente lo que se dibuja: lo que tiene su ojito encendido y cae dentro del rango y de la zona visible
  useEffect(() => {
    onVisibles?.({
      sr: capas.sr ? [...a.soportes, ...a.resistencias] : [],
      cruces: capas.tendencia ? cruces : [],
      senalesInd: capas.indicadores ? senalesInd : [],
      confluencias: capas.tendencia && capas.indicadores ? confluenciasVis : [],
      noticias: capas.noticias ? noticias : [],
      inusuales: inusuales.map(({ slot: _s, despues: _d, ...c }) => c),
      calendario: capas.calendario ? cal.map(({ slot: _s, ...e }) => e) : [],
      gaps: capas.gaps ? detectarGaps(a.velas).filter((g) => g.idx - 1 >= ini) : [],
    });
  }, [a, ini, pMin, pMax, futuro, capas.sr, capas.tendencia, capas.indicadores, capas.noticias, capas.actividad, capas.calendario, capas.gaps]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- etiquetas del eje derecho (sin encimarse) ----------
  const crudas: Omit<Etiqueta, 'y'>[] = [];
  if (capas.sr) {
    for (const l of [...a.soportes, ...a.resistencias]) {
      const sop = l.tipo === 'SOPORTE';
      crudas.push({ clave: `${l.tipo}${l.precio}`, y0: y(l.precio), texto: `${sop ? 'S' : 'R'} ${n2(l.precio)}`, fondo: sop ? 'var(--up)' : 'var(--down)', tinta: '#06090d',
        nombre: `${sop ? 'Soporte' : 'Resistencia'} · ${l.toques} toques`, ayuda: `${sop ? 'Soporte' : 'Resistencia'} en ${n2(l.precio)}: el precio rebotó ${l.toques} veces en este nivel.` });
    }
  }
  if (plan && capas.operacion) {
    for (const k of [...new Set(strikes)]) {
      const principal = k === plan.strikePrincipal;
      crudas.push({ clave: `k${k}`, y0: y(k), texto: `K ${n2(k)}`, fondo: 'var(--panel)', tinta: colorPlan, nombre: principal ? 'Strike principal' : 'Strike', ayuda: `Strike ${n2(k)} de la operación sugerida.` });
    }
    for (const b of bes) crudas.push({ clave: `be${b}`, y0: y(b), texto: `BE ${n2(b)}`, fondo: 'var(--panel)', tinta: 'var(--amber)', nombre: 'Breakeven', ayuda: `Breakeven ${n2(b)}: arriba o abajo de aquí cambia de pérdida a ganancia al vencimiento.` });
  }
  crudas.push({ clave: 'spot', y0: y(a.spot), texto: n2(a.spot), fondo: 'var(--text-strong)', tinta: '#06090d', ayuda: `Último precio: ${n2(a.spot)}` });
  const etiquetas = acomodar(crudas, yTop + TAG_H / 2, yTop + PRICE_H - TAG_H / 2);
  // Las marcas de la rejilla se ocultan si una etiqueta les quedaría encima
  const tickLibre = (t: number) => !etiquetas.some((e) => Math.abs(e.y - y(t)) < 13);

  // Nombres de los niveles: en la zona futura (sin velas), pegados al eje y a la altura de su etiqueta
  const xZonaFut = xHoy + sw / 2;
  const caben = xEje - xZonaFut > 96;

  // ---------- operación ----------
  let op: ReactNode = null;
  if (plan && capas.operacion) {
    const sE = slotDe(plan.fechaInicio) ?? velas.length - 1;
    const sS = slotDe(plan.fechaFin) ?? slots - 1;
    const xE = x(sE);
    const xS = x(sS);
    const precioE = sE < velas.length ? velas[sE].c : a.spot;
    const etiquetaE = `${accionTxt(plan)} · Δ ${Math.abs(plan.deltaPrincipal).toFixed(2)}`;
    const wE = Math.max(118, etiquetaE.length * 6.3 + 14);
    const wS = 116;
    // Lugar por defecto: en la banda de arriba; ENTRADA a la izquierda de HOY y SALIDA a la derecha
    const baseE = limitarCaja(xE - wE - 10 + mover.entrada.dx, 6 + mover.entrada.dy, wE, 32);
    const baseS = limitarCaja(Math.max(xE + 10, xS - wS / 2) + mover.salida.dx, 6 + mover.salida.dy, wS, 30);
    const conector = (ax: number, ay: number, bx: number, by: number, w: number, h: number) => {
      // va del punto real al borde más cercano de la caja
      const cx = Math.min(Math.max(ax, bx), bx + w);
      const cy = ay < by ? by : ay > by + h ? by + h : ay;
      return <line x1={ax} y1={ay} x2={cx} y2={cy} stroke={colorPlan} strokeDasharray="2 3" opacity={0.8} pointerEvents="none" />;
    };
    const estiloArrastre = { cursor: arrastrando ? 'grabbing' : 'grab', touchAction: 'none' as const };
    op = (
      <g>
        <rect x={xE} y={yTop} width={Math.max(0, xS - xE)} height={PRICE_H} fill="var(--down)" opacity={0.05} pointerEvents="none" />
        {plan.zonasGanancia.map(([lo, hi], k) => {
          const y1 = y(Math.min(hi, pMax));
          const y2 = y(Math.max(lo, pMin));
          return y2 > y1 ? <rect key={k} x={xE} y={y1} width={Math.max(0, xS - xE)} height={y2 - y1} fill="var(--up)" opacity={0.11} pointerEvents="none" /> : null;
        })}
        {bes.map((b) => <line key={`be${b}`} x1={xE} x2={xEje} y1={y(b)} y2={y(b)} stroke="var(--amber)" strokeDasharray="2 3" strokeWidth={1.2} />)}
        {[...new Set(strikes)].map((k) => {
          const principal = k === plan.strikePrincipal;
          return <line key={`k${k}`} x1={xE} x2={xEje} y1={y(k)} y2={y(k)} stroke={colorPlan} strokeWidth={principal ? 1.6 : 1} strokeDasharray={principal ? undefined : '5 4'} opacity={principal ? 1 : 0.75} />;
        })}
        <line x1={xE} y1={y(precioE)} x2={xS} y2={y(plan.strikePrincipal)} stroke={colorPlan} strokeDasharray="1 4" strokeWidth={1.4} />
        <circle cx={xE} cy={y(precioE)} r={6} fill={colorPlan} stroke="var(--bg)" strokeWidth={2} />
        <rect x={xS - 5} y={y(plan.strikePrincipal) - 5} width={10} height={10} fill="var(--bg)" stroke={colorPlan} strokeWidth={2} />
        {conector(xE, y(precioE), baseE.bx, baseE.by, wE, 32)}
        {conector(xS, y(plan.strikePrincipal), baseS.bx, baseS.by, wS, 30)}
        {/* entrada (arrastrable) */}
        <g transform={`translate(${baseE.bx}, ${baseE.by})`} style={estiloArrastre} role="button" aria-label="Etiqueta de entrada: arrástrala para moverla"
          onPointerDown={empezar('entrada')} onPointerMove={arrastrar('entrada')} onPointerUp={soltar} onPointerCancel={soltar}
          onMouseEnter={(e) => mostrarTip(e, <><h4>ENTRADA · {fechaLarga(plan.fechaInicio)}</h4><p>{etiquetaE}</p><p className="muted">Precio de la acción {n2(precioE)}. Arrastra la etiqueta si tapa algo.</p></>)} onMouseLeave={() => setTip(null)}>
          <rect width={wE} height={32} rx={2} fill="var(--panel)" stroke={colorPlan} />
          <text x={7} y={13} fontSize={10} fontWeight={600} fill={colorPlan}>ENTRADA · {fechaCorta(plan.fechaInicio)}</text>
          <text x={7} y={26} fontSize={10.5} fill="var(--text-strong)">{etiquetaE}</text>
          <text x={wE - 9} y={12} fontSize={9} fill="var(--dim)" textAnchor="middle">⠿</text>
        </g>
        {/* salida (arrastrable) */}
        <g transform={`translate(${baseS.bx}, ${baseS.by})`} style={estiloArrastre} role="button" aria-label="Etiqueta de salida: arrástrala para moverla"
          onPointerDown={empezar('salida')} onPointerMove={arrastrar('salida')} onPointerUp={soltar} onPointerCancel={soltar}
          onMouseEnter={(e) => mostrarTip(e, <><h4>SALIDA · {fechaLarga(plan.fechaFin)}</h4><p>Vence la pata principal, strike {n2(plan.strikePrincipal)} ({plan.dteFin} días). Cerrar, rolar o dejar asignar.</p><p className="muted">Arrastra la etiqueta si tapa algo.</p></>)} onMouseLeave={() => setTip(null)}>
          <rect width={wS} height={30} rx={2} fill="var(--panel)" stroke={colorPlan} />
          <text x={7} y={12.5} fontSize={10} fontWeight={600} fill={colorPlan}>SALIDA · {fechaCorta(plan.fechaFin)}</text>
          <text x={7} y={24.5} fontSize={10.5} fill="var(--text-strong)">K {n2(plan.strikePrincipal)} · {plan.dteFin} d</text>
          <text x={wS - 9} y={12} fontSize={9} fill="var(--dim)" textAnchor="middle">⠿</text>
        </g>
      </g>
    );
  }

  // ---------- textos sin encimarse ----------
  // Cada texto del área de precios reserva su caja; si caería encima de otro que ya está, no se dibuja (su información
  // sigue en el tooltip). Prioridad: HOY, velas de proyección, nombres de los niveles, cruces, confluencias,
  // indicadores y actividad de opciones.
  type Caja = { x: number; y: number; w: number; h: number };
  const cajas: Caja[] = [];
  const cruza = (p: Caja, q: Caja) => p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h;
  const reservar = (c: Caja, forzar = false) => {
    if (!forzar && cajas.some((o) => cruza(o, c))) return false;
    cajas.push(c);
    return true;
  };
  // Ancho aproximado del texto: 0.62 × tamaño de letra por carácter (fuente del sistema)
  const cajaTexto = (tx: number, ty: number, texto: string, fs: number, ancla: 'start' | 'middle' | 'end' = 'start'): Caja => {
    const w = texto.length * fs * 0.62 + 2;
    return { x: ancla === 'middle' ? tx - w / 2 : ancla === 'end' ? tx - w : tx, y: ty - fs, w, h: fs + 3 };
  };
  reservar(cajaTexto(xZonaFut + 4, yTop + 11, 'HOY', 9.5), true);
  // Los rombos de RSI/MACD (con su letra) también apartan su lugar, para que ninguna etiqueta caiga encima
  if (capas.indicadores) {
    for (const sI of senalesInd) {
      const alc = sI.tipo === 'RSI_SOBREVENTA' || sI.tipo === 'MACD_ALCISTA';
      const cyI = alc ? y(a.velas[sI.idx].l) + 30 : y(a.velas[sI.idx].h) - 30;
      reservar({ x: x(sI.idx - ini) - 7, y: cyI - 7, w: 14, h: 14 }, true);
    }
  }
  const bwProy = Math.max(4, sw * 0.7);
  const velasProy = dibProy.flatMap((v) => { const slot = slotDe(v.fecha); return slot == null ? [] : [{ v, cx: x(slot) }]; });
  const centroProy = proy.flatMap((v) => { const slot = slotDe(v.fecha); return slot == null ? [] : [{ v, cx: x(slot) }]; });
  velasProy.forEach(({ v, cx }) => reservar({ x: cx - bwProy / 2 - 2, y: y(v.h) - 2, w: bwProy + 4, h: y(v.l) - y(v.h) + 4 }, true));
  // Rango probable 80% (zona sombreada): sale del cierre de HOY y se abre con √días hasta el día 10
  // El rango y la línea central salen SIEMPRE del modelo ganador (centro honesto), aunque las velas sean el escenario
  const bandaProy = centroProy.length ? (() => {
    const inicio = `${x(velas.length - 1)},${y(velas[velas.length - 1].c)}`;
    const arriba = centroProy.map(({ v, cx }) => `${cx},${y(v.alto)}`);
    const abajo = centroProy.map(({ v, cx }) => `${cx},${y(v.bajo)}`);
    const centro = centroProy.map(({ v, cx }) => `${cx},${y(v.c)}`);
    return { area: `M${inicio} L${arriba.join(' L')} L${[...abajo].reverse().join(' L')} Z`, arriba: [inicio, ...arriba].join(' '), abajo: [inicio, ...abajo].join(' '), centro: [inicio, ...centro].join(' ') };
  })() : null;
  const finProy = centroProy.length ? centroProy[centroProy.length - 1].v : null;
  const nombres = capas.etiquetas && caben
    ? etiquetas.filter((e) => e.nombre && e.clave !== 'spot' && !e.clave.startsWith('k') && !e.clave.startsWith('be'))
      .filter((e) => { const w = e.nombre!.length * 5.6 + 10; return reservar({ x: xEje - w - 4, y: e.y - 7, w, h: 14 }); })
    : [];

  // Gaps de precio (≥ 2%, mismo umbral que la razón "gap" de la actividad inusual) dentro del rango visible
  const gaps = capas.gaps ? detectarGaps(a.velas).filter((g) => g.idx - 1 >= ini) : [];
  // Gap de HOY (la última vela): es el mismo que menciona la razón "gap" de las flechas de actividad inusual
  const gapHoy = detectarGaps(a.velas.slice(-2))[0] ?? null;

  const hv = hover && hover.slot < velas.length ? velas[hover.slot] : null;
  const diasAltos = [...new Set(noticias.filter((e) => e.impacto === 'ALTO').map((e) => e.idx))];

  return (
    <div className="chart-wrap" ref={ref} onMouseLeave={() => { setHover(null); setTip(null); }}>
      <svg width={ancho} height={alto} viewBox={`0 0 ${ancho} ${alto}`} onMouseMove={onMove} role="img" aria-label={`Gráfica de velas de ${a.perfil.ticker}`}>
        {/* zona futura */}
        <rect x={xZonaFut} y={yTop} width={Math.max(0, xEje - xZonaFut)} height={yAxis - yTop} fill="#0e1218" />
        {/* rejilla */}
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD_L} x2={xEje} y1={y(t)} y2={y(t)} stroke="var(--line-soft)" />
            {tickLibre(t) && <text x={xEje + 8} y={y(t) + 4} fontSize={10.5} fill="var(--dim)">{n2(t)}</text>}
          </g>
        ))}
        {[...meses, ...mesesFut].map((m) => (
          <g key={m.f}>
            <line x1={x(m.i) - sw / 2} x2={x(m.i) - sw / 2} y1={yTop} y2={yAxis} stroke="var(--line-soft)" />
            <text x={x(m.i) - sw / 2 + 4} y={yAxis + 15} fontSize={10.5} fill="var(--dim)">{nombreMes(m.f)}</text>
          </g>
        ))}
        <line x1={PAD_L} x2={xEje} y1={yTop} y2={yTop} stroke="var(--line-soft)" />
        <line x1={PAD_L} x2={xEje} y1={yStrip - GAP / 2} y2={yStrip - GAP / 2} stroke="var(--line)" />
        <line x1={PAD_L} x2={xEje} y1={yVol - GAP / 2} y2={yVol - GAP / 2} stroke="var(--line)" />
        <line x1={PAD_L} x2={xEje} y1={yAxis} y2={yAxis} stroke="var(--line)" />
        <text x={PAD_L + 2} y={yVol + 10} fontSize={9.5} fill="var(--dim)">VOL</text>

        {/* hoy */}
        <line x1={xZonaFut} x2={xZonaFut} y1={yTop} y2={yAxis} stroke="var(--accent)" strokeDasharray="3 3" opacity={0.6} />
        <text x={xZonaFut + 4} y={yTop + 11} fontSize={9.5} fill="var(--accent)">HOY</text>

        {/* noticias de alto impacto: UNA línea tenue por día */}
        {capas.noticias && diasAltos.map((idx) => (
          <line key={`nl${idx}`} x1={x(idx - ini)} x2={x(idx - ini)} y1={yTop} y2={yStrip} stroke="var(--news)" opacity={resaltado?.tipo === 'news' && resaltado.idx === idx ? 0.7 : 0.1} />
        ))}

        {/* soportes y resistencias (solo la línea; el precio va en el eje y el nombre en la zona futura) */}
        {capas.sr && [...a.soportes, ...a.resistencias].map((l) => (
          <line key={`${l.tipo}${l.precio}`} x1={PAD_L} x2={xEje} y1={y(l.precio)} y2={y(l.precio)} stroke={l.tipo === 'SOPORTE' ? 'var(--up)' : 'var(--down)'} strokeDasharray="6 4" strokeWidth={1 + l.fuerza} opacity={0.6} />
        ))}

        {/* volumen */}
        {capas.volumen && velas.map((v, i) => {
          const h = (v.v / vMax) * (VOL_H - 6);
          return <rect key={`v${i}`} x={x(i) - sw * 0.36} y={yAxis - h} width={Math.max(1, sw * 0.72)} height={h} fill={v.c >= v.o ? 'var(--up)' : 'var(--down)'} opacity={0.4} />;
        })}

        {/* velas de PROYECCIÓN (zona futura): solo el contorno (cuerpo hueco) y mecha sólida, del color de su dirección.
            Lo que pasó en cada una (rebote / ruptura) está en su tooltip y en la tabla de abajo. */}
        {bandaProy && finProy && (
          <g aria-label="Rango probable de la proyección (80%)" onMouseEnter={(e) => mostrarTip(e, <><h4>RANGO PROBABLE · 80%</h4><p>En la historia de {a.perfil.ticker}, 8 de cada 10 veces el cierre real quedó dentro de esta zona.</p><div className="kv"><span className="muted">Día 10 ({fechaLarga(finProy.fecha)})</span><span>{n2(finProy.bajo)} – {n2(finProy.alto)}</span></div><p className="muted">Ancho = volatilidad diaria × √días × errores reales del backtest. Detalle en la tabla de abajo.</p></>)} onMouseLeave={() => setTip(null)}>
            <path d={bandaProy.area} fill="var(--accent)" opacity={0.1} />
            <polyline points={bandaProy.arriba} fill="none" stroke="var(--accent)" strokeDasharray="3 3" strokeWidth={1} opacity={0.55} />
            <polyline points={bandaProy.abajo} fill="none" stroke="var(--accent)" strokeDasharray="3 3" strokeWidth={1} opacity={0.55} />
          </g>
        )}
        {bandaProy && finProy && (
          // Línea central: el camino del modelo que menos se equivocó en esta empresa (lo más probable)
          <polyline aria-label="Camino central de la proyección" points={bandaProy.centro} fill="none" stroke="var(--accent)" strokeWidth={1.6} opacity={0.9}
            onMouseEnter={(e) => mostrarTip(e, <><h4>CAMINO CENTRAL</h4><p>Lo más probable según el backtest de {a.perfil.ticker}: el modelo que menos se equivocó en su historia.</p><div className="kv"><span className="muted">Día 10 ({fechaLarga(finProy.fecha)})</span><span>{n2(finProy.c)}</span></div></>)} onMouseLeave={() => setTip(null)} />
        )}
        {velasProy.length > 0 && (
          <g aria-label="Velas de proyección S/R">
            {velasProy.map(({ v, cx }) => {
              // Verde si sube, roja si baja; si casi no se mueve (abre = cierra) gris neutro, no azul (el azul es el rango 80%)
              const color = v.c > v.o ? 'var(--up)' : v.c < v.o ? 'var(--down)' : 'var(--muted)';
              const top = y(Math.max(v.o, v.c));
              // Escenario (no ganó el backtest): atenuado y con contorno punteado
              const tenue = !!escenarioProy;
              return (
                <g key={`p${v.fecha}`} opacity={tenue ? 0.5 : 1} onMouseEnter={(e) => mostrarTip(e, <><h4>PROYECCIÓN · {fechaLarga(v.fecha)}</h4><div className="kv"><span className="muted">Apertura</span><span>{n2(v.o)}</span><span className="muted">Máximo</span><span>{n2(v.h)}</span><span className="muted">Mínimo</span><span>{n2(v.l)}</span><span className="muted">Cierre</span><span>{n2(v.c)}</span><span className="muted">Rango 80% del cierre</span><span>{n2(v.bajo)} – {n2(v.alto)}</span></div><p><b>{v.texto}</b></p><p className="muted">{tenue
                  ? 'Escenario de tendencia (100% de la tendencia + S/R): hacia dónde jala la tendencia y dónde rebotaría. NO ganó el backtest en esta empresa; lo más probable es la línea central. El rango 80% es del modelo ganador.'
                  : 'Camino central: sale de la vela anterior con el modelo que menos se equivocó en esta empresa (tendencia, ATR y soportes/resistencias). El cierre real puede caer en cualquier parte del rango. No es un pronóstico.'}</p></>)} onMouseLeave={() => setTip(null)}>
                  <rect x={cx - bwProy / 2 - 2} y={y(v.h)} width={bwProy + 4} height={Math.max(4, y(v.l) - y(v.h))} fill="transparent" />
                  <line x1={cx} x2={cx} y1={y(v.h)} y2={top} stroke={color} strokeWidth={1.2} />
                  <line x1={cx} x2={cx} y1={y(Math.min(v.o, v.c))} y2={y(v.l)} stroke={color} strokeWidth={1.2} />
                  <rect x={cx - bwProy / 2} y={top} width={bwProy} height={Math.max(1.5, y(Math.min(v.o, v.c)) - top)} fill="none" stroke={color} strokeWidth={1.4} strokeDasharray={tenue ? '2 2' : undefined} />
                </g>
              );
            })}
          </g>
        )}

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

        {/* gaps: franja entre el cierre de la vela anterior y la apertura de la vela con gap */}
        {gaps.map((g) => {
          const x0 = x(g.idx - 1 - ini);
          const x1 = x(g.idx - ini);
          const yA = y(Math.max(g.cierrePrevio, g.apertura));
          const yB = y(Math.min(g.cierrePrevio, g.apertura));
          const alcista = g.tipo === 'ALCISTA';
          const color = alcista ? 'var(--up)' : 'var(--down)';
          const txt = etiquetaGap(g);
          const ty = alcista ? yA - 5 : yB + 12;
          return (
            <g key={`gap${g.idx}`} onMouseEnter={(e) => mostrarTip(e, <><h4>GAP {alcista ? 'ALCISTA' : 'BAJISTA'} · {fechaLarga(g.fecha)}</h4><p>Cierre anterior <b>{n2(g.cierrePrevio)}</b> → apertura <b>{n2(g.apertura)}</b> ({alcista ? '+' : '−'}{(Math.abs(g.pct) * 100).toFixed(1)}%).</p><p className="muted">{g.rellenado ? `Rellenado el ${fechaLarga(g.rellenado)}: el precio regresó a ${n2(g.cierrePrevio)}.` : `Sigue abierto: el precio no ha regresado a ${n2(g.cierrePrevio)}.`}</p><p className="muted">Gap = la vela abre 2% o más lejos del cierre anterior (mismo criterio que la razón "gap" de la actividad inusual).</p></>)} onMouseLeave={() => setTip(null)}>
              <rect x={x0} y={yA} width={Math.max(4, x1 - x0)} height={Math.max(2, yB - yA)} fill={color} opacity={0.25} stroke={color} strokeOpacity={0.6} />
              {capas.etiquetas && reservar(cajaTexto(x1, ty, txt, 9, 'middle')) && (() => {
                const c = cajaTexto(x1, ty, txt, 9, 'middle');
                // Fondo oscuro detrás del texto para que se lea aunque quede sobre velas
                return <><rect x={c.x - 2} y={c.y - 1} width={c.w + 4} height={c.h + 1} rx={2} fill="var(--bg)" opacity={0.85} pointerEvents="none" /><text x={x1} y={ty} textAnchor="middle" fontSize={9} fontWeight={700} fill={color} pointerEvents="none">{txt}</text></>;
              })()}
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
              const resalta = resaltado?.tipo === 'cruce' && resaltado.idx === c.idx; // desde la bitácora
              // Cruce real (punto hueco) → señal confirmada VELAS_CONFIRMACION velas después (círculo + triángulo)
              const xc = c.idxCruce >= ini ? x(c.idxCruce - ini) : null;
              const ycz = y(a.sma20[c.idxCruce] ?? c.precio);
              return (
                <g key={`c${c.idx}`} onMouseEnter={(e) => mostrarTip(e, <><h4>SEÑAL DE {c.tipo} CONFIRMADA · {fechaLarga(a.velas[c.idx].fecha)}</h4><p>{c.motivo}</p><p className="muted">Cruce el {fechaLarga(a.velas[c.idxCruce].fecha)} (punto hueco); la señal se marca {VELAS_CONFIRMACION} velas después si el cruce se sostiene.</p><p className="muted">Cierre {n2(a.velas[c.idx].c)} · SMA20 {a.sma20[c.idx] != null ? n2(a.sma20[c.idx]!) : '—'} · SMA50 {a.sma50[c.idx] != null ? n2(a.sma50[c.idx]!) : '—'}</p></>)} onMouseLeave={() => setTip(null)}>
                  {xc != null && <><circle cx={xc} cy={ycz} r={3} fill="var(--bg)" stroke={compra ? 'var(--up)' : 'var(--down)'} opacity={0.8} /><line x1={xc} y1={ycz} x2={cx} y2={yi} stroke={compra ? 'var(--up)' : 'var(--down)'} strokeDasharray="2 2" opacity={0.7} /></>}
                  <circle cx={cx} cy={yi} r={resalta ? 11 : 7} fill="none" stroke={compra ? 'var(--up)' : 'var(--down)'} strokeWidth={resalta ? 3 : 1.5} />
                  <path d={compra ? `M${cx},${yt - 6} l6,9 h-12z` : `M${cx},${yt + 6} l6,-9 h-12z`} fill={compra ? 'var(--up)' : 'var(--down)'} />
                  {capas.etiquetas && reservar(cajaTexto(cx, compra ? yt + 15 : yt - 9, compra ? 'COMPRA' : 'VENTA', 9.5, 'middle')) && <text x={cx} y={compra ? yt + 15 : yt - 9} textAnchor="middle" fontSize={9.5} fontWeight={600} fill={compra ? 'var(--up)' : 'var(--down)'}>{compra ? 'COMPRA' : 'VENTA'}</text>}
                </g>
              );
            })}
          </g>
        )}

        {/* confluencias: cruce de medias reforzado por RSI o MACD en la misma dirección (se ve con las dos capas encendidas) */}
        {capas.tendencia && capas.indicadores && confluenciasVis.map((k) => {
          const cx = x(k.idx - ini);
          const yi = y(a.sma20[k.idx] ?? k.precio);
          return (
            <g key={`k${k.idx}`} onMouseEnter={(e) => mostrarTip(e, <><h4>CONFLUENCIA DE {k.tipo} · {fechaLarga(a.velas[k.idx].fecha)}</h4><p>{k.motivo}</p><p className="muted">{k.fuerza === 2 ? 'Coinciden RSI y MACD: señal más fuerte' : 'Coincide una señal de indicadores'}</p></>)} onMouseLeave={() => setTip(null)}>
              <circle cx={cx} cy={yi} r={k.fuerza === 2 ? 15 : 13} fill="none" stroke="var(--accent)" strokeWidth={1.5} strokeDasharray="3 2" />
              {reservar(cajaTexto(cx, yi - 19, k.fuerza === 2 ? '★★' : '★', 11, 'middle')) && <text x={cx} y={yi - 19} textAnchor="middle" fontSize={11} fill="var(--accent)">{k.fuerza === 2 ? '★★' : '★'}</text>}
              {capas.etiquetas && reservar(cajaTexto(cx, yi - 30, 'CONFLUENCIA', 9, 'middle')) && <text x={cx} y={yi - 30} textAnchor="middle" fontSize={9} fontWeight={600} fill="var(--accent)">CONFLUENCIA</text>}
            </g>
          );
        })}

        {/* indicadores: RSI en sobrecompra/sobreventa y cruces del MACD (rombo con su letra; más lejos de la vela que los cruces de medias) */}
        {capas.indicadores && senalesInd.map((s) => {
          const cx = x(s.idx - ini);
          const alcista = s.tipo === 'RSI_SOBREVENTA' || s.tipo === 'MACD_ALCISTA';
          const rsiS = s.tipo.startsWith('RSI');
          const cy = alcista ? y(a.velas[s.idx].l) + 30 : y(a.velas[s.idx].h) - 30;
          const resalta = resaltado?.tipo === 'indicador' && resaltado.idx === s.idx; // desde la bitácora
          const r = resalta ? 9 : 6;
          const color = alcista ? 'var(--up)' : 'var(--down)';
          return (
            <g key={`i${s.idx}${s.tipo}`} onMouseEnter={(e) => mostrarTip(e, <><h4>{rsiS ? 'RSI' : 'MACD'} · {fechaLarga(a.velas[s.idx].fecha)}</h4><p>{s.motivo}</p><p className="muted">Cierre {n2(s.precio)}{s.tipo.startsWith('MACD') ? ` · Histograma ${s.valor.toFixed(2)}` : ''}</p></>)} onMouseLeave={() => setTip(null)}>
              <path d={`M${cx},${cy - r} l${r},${r} l${-r},${r} l${-r},${-r}z`} fill="var(--bg)" stroke={color} strokeWidth={resalta ? 2.5 : 1.5} />
              <text x={cx} y={cy + 3} textAnchor="middle" fontSize={8} fontWeight={700} fill={color}>{rsiS ? 'R' : 'M'}</text>
              {capas.etiquetas && reservar(cajaTexto(cx, alcista ? cy + r + 11 : cy - r - 4, rsiS ? 'RSI bajo' : 'MACD ↑', 9, 'middle')) && <text x={cx} y={alcista ? cy + r + 11 : cy - r - 4} textAnchor="middle" fontSize={9} fontWeight={600} fill={color}>{rsiS ? (alcista ? 'RSI bajo' : 'RSI alto') : (alcista ? 'MACD ↑' : 'MACD ↓')}</text>}
            </g>
          );
        })}

        {/* noticias: una marca por día; si hay varias muestra el número; filas escalonadas para que no se encimen */}
        {capas.noticias && marcas.map((m) => {
          const c = m.tono > 0 ? 'var(--up)' : m.tono < 0 ? 'var(--down)' : 'var(--muted)';
          const on = resaltado?.tipo === 'news' && resaltado.idx === m.idx;
          const yM = yStrip + 1 + m.fila * 16;
          const letra = m.lista.length > 1 ? String(m.lista.length) : LETRA[m.lista[0].tipo];
          return (
            <g key={`n${m.idx}`}
              onMouseEnter={(ev) => { onResaltar({ tipo: 'news', idx: m.idx }); mostrarTip(ev, <><h4>{fechaCorta(m.lista[0].fecha)}{m.lista[m.lista.length - 1].fecha !== m.lista[0].fecha ? ` a ${fechaCorta(m.lista[m.lista.length - 1].fecha)}` : ''} · {m.lista.length} noticia{m.lista.length > 1 ? 's' : ''}</h4>{m.lista.slice(-6).reverse().map((e, k) => <p key={k} style={{ marginBottom: 3 }}><b>{LETRA[e.tipo]}</b> <span className="muted">{fechaCorta(e.fecha)}</span> {e.titular} <span className="muted">· {e.tono.toLowerCase()}</span></p>)}{m.lista.length > 6 && <p className="muted">y {m.lista.length - 6} más (ver tabla de noticias)</p>}</>); }}
              onMouseLeave={() => { onResaltar(null); setTip(null); }}>
              <rect x={m.cx - 7} y={yM} width={14} height={14} rx={2} fill={on ? c : 'var(--panel)'} stroke={c} strokeWidth={m.peor === 'ALTO' ? 2 : 1} />
              <text x={m.cx} y={yM + 10.5} textAnchor="middle" fontSize={9.5} fontWeight={700} fill={on ? '#06090d' : c}>{letra}</text>
            </g>
          );
        })}

        {/* calendario futuro */}
        {capas.calendario && cal.map((e, k) => {
          const cx = x(e.slot!);
          const etiqueta = capas.etiquetas && (k === cal.length - 1 || x(cal[k + 1].slot!) - cx > CAL[e.tipo].length * 6 + 16);
          return (
            <g key={`${e.tipo}${e.fecha}`} onMouseEnter={(ev) => mostrarTip(ev, <><h4>{CAL[e.tipo].toUpperCase()} · {fechaLarga(e.fecha)}</h4><p>{e.etiqueta}</p></>)} onMouseLeave={() => setTip(null)}>
              <line x1={cx} x2={cx} y1={yTop} y2={yStrip + 8} stroke="var(--muted)" strokeDasharray="1 4" opacity={0.35} />
              <path d={`M${cx},${yStrip + 8} l6,7 l-6,7 l-6,-7z`} fill="var(--panel-3)" stroke="var(--muted)" />
              {etiqueta && <text x={cx + 9} y={yStrip + 19} fontSize={9.5} fill="var(--muted)">{CAL[e.tipo]}</text>}
            </g>
          );
        })}

        {/* actividad inusual de opciones */}
        {inusuales.map((c) => {
          const cy = y(c.strike);
          // Si la flecha caería encima de una vela de proyección, se recorre a la derecha hasta el primer hueco libre
          // (queda junto a su fecha; el tooltip dice el vencimiento exacto)
          let cx = x(c.slot);
          for (let k = 0; k < VELAS_PROYECCION; k++) {
            const choque = velasProy.find((p) => Math.abs(p.cx - cx) < bwProy / 2 + 7 && cy >= y(p.v.h) - 7 && cy <= y(p.v.l) + 7);
            if (!choque) break;
            cx = choque.cx + bwProy / 2 + 8;
          }
          const call = c.tipo === 'CALL';
          const detalle = detalleRazones(c, a.velas);
          const razones = detalle.map((r) => r.texto);
          return (
            <g key={`act${c.occ}`} aria-label={`Actividad inusual ${c.tipo} ${n2(c.strike)}: ${razones.join('; ')}`} onMouseEnter={(ev) => mostrarTip(ev, <><h4>ACTIVIDAD INUSUAL · {c.tipo} {n2(c.strike)} · vence {fechaLarga(c.vence)}</h4><p><b>¿Por qué se marcó?</b></p><ul className="razones">{detalle.map((r) => <li key={r.texto}>{r.texto} <span className={`fuente fuente-${r.fuente}`}>{etiquetaFuente(r.fuente)}</span><br /><span className="muted regla">{r.regla}</span></li>)}</ul><p className="muted">Volumen hoy {n0(c.volumen)} contra open interest {n0(c.openInterest)}.</p>{gapHoy && <p className="muted">Hoy hubo {etiquetaGap(gapHoy)} (marcado en la gráfica). {gapAplica(c, a.velas) ? `Cuenta como razón de este ${c.tipo.toLowerCase()}: va en la misma dirección.` : `No cuenta para este ${c.tipo.toLowerCase()}: el gap va en la dirección contraria (gap bajista ↔ puts, alcista ↔ calls).`}</p>}{c.primaTotal != null && <p className="muted">Prima negociada ≈ ${n0(c.primaTotal)}</p>}{c.despues && <p className="muted">Vence después del área visible.</p>}</>)} onMouseLeave={() => setTip(null)}>
              <path d={call ? `M${cx},${cy - 6} l6,10 h-12z` : `M${cx},${cy + 6} l6,-10 h-12z`} fill="var(--cyan)" stroke="var(--bg)" opacity={0.9} />
              {capas.etiquetas && c.ratio != null && reservar(cajaTexto(cx + 8, cy + 3.5, `${c.ratio.toFixed(1)}×`, 9)) && <text x={cx + 8} y={cy + 3.5} fontSize={9} fontWeight={600} fill="var(--cyan)" pointerEvents="none">{c.ratio.toFixed(1)}×</text>}
            </g>
          );
        })}

        {/* precio actual: solo la línea (la etiqueta va con las demás del eje) */}
        <line x1={PAD_L} x2={xEje} y1={y(a.spot)} y2={y(a.spot)} stroke="var(--text-strong)" strokeDasharray="1 3" opacity={0.35} />

        {/* nombres de los niveles en la zona futura, a la altura de su etiqueta del eje */}
        {nombres.map((e) => {
          const w = e.nombre!.length * 5.6 + 10;
          return (
            <g key={`nom${e.clave}`} pointerEvents="none">
              <rect x={xEje - w - 4} y={e.y - 7} width={w} height={14} rx={2} fill="#0e1218" opacity={0.85} />
              <text x={xEje - 9} y={e.y + 3.5} fontSize={9.5} textAnchor="end" fill={e.fondo}>{e.nombre}</text>
            </g>
          );
        })}

        {op}

        {/* etiquetas del eje derecho, acomodadas; la línea guía apunta al precio real si se tuvo que mover */}
        {etiquetas.map((e) => (
          <g key={`tag${e.clave}`} onMouseEnter={(ev) => mostrarTip(ev, <p>{e.ayuda}</p>)} onMouseLeave={() => setTip(null)}>
            <path d={`M${xEje},${e.y0} L${xEje + 5},${e.y0} L${xEje + 7},${e.y}`} fill="none" stroke={e.tinta === '#06090d' ? e.fondo : e.tinta} opacity={0.8} />
            <rect x={xEje + 7} y={e.y - TAG_H / 2} width={PAD_R - 9} height={TAG_H} rx={2} fill={e.fondo} stroke={e.fondo === 'var(--panel)' ? e.tinta : 'none'} opacity={0.95} />
            <text x={xEje + 11} y={e.y + 4} fontSize={10.5} fontWeight={600} fill={e.tinta}>{e.texto}</text>
          </g>
        ))}

        {/* cruz del cursor */}
        {hover && !tip && !arrastrando && (
          <g pointerEvents="none">
            <line x1={x(hover.slot)} x2={x(hover.slot)} y1={yTop} y2={yAxis} stroke="var(--muted)" strokeDasharray="3 3" opacity={0.6} />
            {hover.y <= yTop + PRICE_H && (
              <>
                <line x1={PAD_L} x2={xEje} y1={hover.y} y2={hover.y} stroke="var(--muted)" strokeDasharray="3 3" opacity={0.6} />
                <rect x={xEje + 7} y={hover.y - 8} width={PAD_R - 9} height={16} fill="#2b3442" />
                <text x={xEje + 11} y={hover.y + 4} fontSize={10.5} fill="var(--text-strong)">{n2(precioDeY(hover.y))}</text>
              </>
            )}
          </g>
        )}
      </svg>

      {/* Datos de la vela: se pone en la esquina contraria al cursor para no tapar lo que se está viendo */}
      {hv && !tip && hover && !arrastrando && (
        <div className="tip" style={{ left: hover.x > ancho / 2 ? 12 : undefined, right: hover.x > ancho / 2 ? undefined : PAD_R + 12, top: TOP_H + 8 }}>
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
      {tip && !arrastrando && (
        <div className="tip" style={{ left: tip.x + 300 > ancho ? tip.x - 290 : tip.x + 14, top: Math.max(4, tip.y - 10) }}>{tip.contenido}</div>
      )}
    </div>
  );
}

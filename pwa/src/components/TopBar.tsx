// FIC: Barra superior: navegación (Mercado, Screener, Posiciones, Órdenes), búsqueda de ticker y estado de mercado/broker.
// FIC: Top bar with hash navigation, ticker search (any US ticker) and market/broker status.
import { useState } from 'react';
import { fechaLarga, habilesHasta, hoyUtc } from '../lib/dates';
import { useEmpresas } from '../hooks/useMercado';
import { SesionBox } from './ApiRecomendaciones';
import { BROKERS, guardarBroker, leerBroker, type BrokerId } from '../broker/broker';

const hoyMercado = (): string => fechaLarga(habilesHasta(hoyUtc(), 1)[0]);

export type Vista =
  | 'mapa'
  | 'screener'
  | 'posiciones'
  | 'ordenes'
  | 'clase';

interface Props { vista: Vista; onTicker: (t: string) => void }

const TICKER_VALIDO = /^[A-Z][A-Z0-9.\-]{0,9}$/;

const mercadoAbierto = () => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date()).map((x) => [x.type, x.value]));
  const m = Number(p.hour) * 60 + Number(p.minute);
  return !['Sat', 'Sun'].includes(p.weekday) && m >= 570 && m < 960;
};

const SECCIONES: [Vista, string][] = [
  ['mapa', 'Mercado'],
  ['screener', 'Screener'],
  ['posiciones', 'Posiciones'],
  ['ordenes', 'Órdenes'],
  ['clase', 'Usuarios'],
];

export default function TopBar({ vista, onTicker }: Props) {
  const [q, setQ] = useState('');
  const [aviso, setAviso] = useState<string | null>(null);
  const abierto = mercadoAbierto();
  const broker = leerBroker();
  const { empresas } = useEmpresas();
  return (
    <header className="topbar">
      <div className="brand">balines<small>/opciones</small></div>
      <nav className="nav" aria-label="Secciones">
        {SECCIONES.map(([id, nombre]) => (
          <a key={id} className={vista === id ? 'on' : ''} aria-current={vista === id ? 'page' : undefined} href={`#/${id}`}>{nombre}</a>
        ))}
      </nav>
      <form className="search" onSubmit={(e) => {
        e.preventDefault();
        const t = q.trim().toUpperCase();
        if (!TICKER_VALIDO.test(t)) { setAviso('Ticker inválido (ej. AAPL, NVDA, BRK.B)'); return; }
        setAviso(null);
        onTicker(t);
        setQ('');
      }}>
        <input list="tickers" value={q} onChange={(e) => { setQ(e.target.value); setAviso(null); }} placeholder="Ticker…" aria-label="Buscar ticker"
          aria-invalid={aviso ? true : undefined} title={aviso ?? 'Cualquier acción de EE. UU.; la lista son las empresas dadas de alta'} />
        <datalist id="tickers">{empresas.map((p) => <option key={p.ticker} value={p.ticker}>{p.nombre}</option>)}</datalist>
      </form>
      <div className="tags">
        <span className={`tag ${abierto ? 'ok' : ''}`}><span className="dot" style={{ background: abierto ? 'var(--up)' : 'var(--dim)' }} />{abierto ? 'Mercado abierto' : <>Cerrado<span className="hide-sm">&nbsp;· {hoyMercado()}</span></>}</span>
        <label className="tag info hide-sm" title="Broker con el que se consultan datos y se mandan órdenes">
          Broker&nbsp;
          <select value={broker} aria-label="Broker" onChange={(e) => {
            const id = e.target.value as BrokerId;
            if (id !== broker && guardarBroker(id)) window.location.reload();
          }}>
            {BROKERS.filter((b) => b.id !== 'ibkr' || broker === 'ibkr').map((b) => <option key={b.id} value={b.id}>{b.nombre} · paper</option>)}
          </select>
        </label>
        <SesionBox />
      </div>
    </header>
  );
}

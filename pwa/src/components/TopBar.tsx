// FIC: Barra superior: navegación, búsqueda de ticker y estado de mercado/broker. / Top bar.
import { useState } from 'react';
import { PERFILES, hoyMercado } from '../lib/mockData';
import { USAR_API } from '../services/screenerApi';

interface Props { onTicker: (t: string) => void }

const mercadoAbierto = () => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date()).map((x) => [x.type, x.value]));
  const m = Number(p.hour) * 60 + Number(p.minute);
  return !['Sat', 'Sun'].includes(p.weekday) && m >= 570 && m < 960;
};

export default function TopBar({ onTicker }: Props) {
  const [q, setQ] = useState('');
  const abierto = mercadoAbierto();
  return (
    <header className="topbar">
      <div className="brand">balines<small>/opciones</small></div>
      <nav className="nav" aria-label="Secciones">
        <a className="on" href="#">Screener</a>
        <a href="#">Posiciones</a>
        <a href="#">Órdenes</a>
        <a href="#">Bitácora</a>
      </nav>
      <form className="search" onSubmit={(e) => { e.preventDefault(); const t = q.trim().toUpperCase(); if (PERFILES.some((p) => p.ticker === t)) { onTicker(t); setQ(''); } }}>
        <input list="tickers" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ticker…" aria-label="Buscar ticker" />
        <datalist id="tickers">{PERFILES.map((p) => <option key={p.ticker} value={p.ticker}>{p.nombre}</option>)}</datalist>
      </form>
      <div className="tags">
        <span className={`tag ${abierto ? 'ok' : ''}`}><span className="dot" style={{ background: abierto ? 'var(--up)' : 'var(--dim)' }} />{abierto ? 'Mercado abierto' : <>Cerrado<span className="hide-sm">&nbsp;· {hoyMercado()}</span></>}</span>
        <span className="tag info hide-sm">Alpaca paper</span>
        <span className={`tag ${USAR_API ? 'ok' : 'warn'} hide-sm`} title={USAR_API ? 'Recomendaciones del backend; gráfica con datos demo' : 'Datos de demostración sembrados por ticker'}>{USAR_API ? 'API + demo' : 'Datos demo'}</span>
      </div>
    </header>
  );
}

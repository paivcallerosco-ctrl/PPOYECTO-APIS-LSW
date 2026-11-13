// FIC: Formatos de números para la UI. / Number formatting helpers.
export const n2 = (x: number) => x.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const n0 = (x: number) => Math.round(x).toLocaleString('en-US');
export const pct = (x: number, d = 1) => `${(x * 100).toFixed(d)}%`;
export const usd = (x: number) => `${x < 0 ? '−' : ''}$${n0(Math.abs(x))}`;
export const usdSigno = (x: number) => `${x < 0 ? '−' : '+'}$${n0(Math.abs(x))}`;
export const montoM = (m: number) => (m >= 100 ? `$${n0(m)}M` : `$${m.toFixed(1)}M`);
export const conSigno = (x: number, d = 2) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(d)}`;

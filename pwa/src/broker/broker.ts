// FIC: Broker activo de la PWA (Alpaca, Webull o IBKR). Se guarda en el navegador (localStorage) y viaja en la
// cabecera x-broker de las peticiones a la API (ver instalar.tsx). Sin almacenamiento disponible se usa Alpaca.
// FIC: Active broker, stored per browser and sent as the x-broker header.
export type BrokerId = 'alpaca' | 'webull' | 'ibkr';

export const BROKERS: { id: BrokerId; nombre: string }[] = [
  { id: 'alpaca', nombre: 'Alpaca' },
  { id: 'webull', nombre: 'Webull' },
  { id: 'ibkr', nombre: 'IBKR' },
];

const CLAVE = 'balines.broker';

export const leerBroker = (): BrokerId => {
  try {
    const v = localStorage.getItem(CLAVE);
    return BROKERS.some((b) => b.id === v) ? (v as BrokerId) : 'alpaca';
  } catch {
    return 'alpaca';
  }
};

export const guardarBroker = (id: BrokerId): boolean => {
  try { localStorage.setItem(CLAVE, id); return true; } catch { return false; }
};

// FIC: Nombre del broker activo para los textos de la interfaz (ej. "Alpaca", "Webull").
export const nombreBroker = (): string => BROKERS.find((b) => b.id === leerBroker())?.nombre ?? 'Alpaca';

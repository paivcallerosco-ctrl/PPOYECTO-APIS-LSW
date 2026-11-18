// FIC: Base de datos elegida de la PWA (Supabase o MongoDB). Se guarda en el navegador (localStorage) y viaja en la
// cabecera x-database de TODAS las peticiones a la API (ver instalar.tsx). Sin almacenamiento se usa Supabase.
// Lo usan el selector del login (LoginPage) y el panel flotante (instalar.tsx); al cambiar, avisa con un evento para que
// los dos selectores muestren siempre lo mismo.
// FIC: Database chosen in the PWA, stored per browser and sent as the x-database header.
export type BaseId = 'supabase' | 'mongo';

export const BASES: { id: BaseId; nombre: string }[] = [
  { id: 'supabase', nombre: 'Supabase' },
  { id: 'mongo', nombre: 'MongoDB' },
];

export const EVENTO_BASE = 'balines:bd';
const CLAVE_BD = 'balines.bd';

const leerGuardada = (): BaseId => {
  try { return localStorage.getItem(CLAVE_BD) === 'mongo' ? 'mongo' : 'supabase'; } catch { return 'supabase'; }
};

let actual: BaseId = leerGuardada();

// Base que se manda en x-database ahora mismo
export const baseActual = (): BaseId => actual;

export const guardarBase = (id: BaseId): void => {
  actual = id;
  try { localStorage.setItem(CLAVE_BD, id); } catch { /* dura lo que la pestaña */ }
  window.dispatchEvent(new Event(EVENTO_BASE));
};

// FIC: Guardado en el NAVEGADOR (IndexedDB) de los datos de mercado de cada empresa, para que al recargar la página o
// volver a Mercado no se vuelvan a descargar (velas, cadenas, IV, noticias, calendario, actividad y fundamentales).
// Solo datos de mercado: nunca llaves, sesión ni datos de la cuenta. Cada registro dura lo mismo que la memoria de
// useMercado (10 minutos) y se guarda por broker (lo de Alpaca no se le muestra a quien eligió Webull).
// IndexedDB y no localStorage: una empresa pesa ~100-300 KB (2 años de velas + cadenas) y localStorage solo deja ~5 MB.
// Si el navegador no deja guardar (modo incógnito, almacenamiento lleno o bloqueado), todo sigue funcionando igual:
// las funciones regresan null / no hacen nada y la PWA descarga como siempre.
// FIC: Browser-side (IndexedDB) cache of per-company market data; silently disabled when storage is unavailable.

const BASE = 'balines-mercado';
const TABLA = 'empresas';
const VERSION = 1;
/** Registros guardados como máximo [Equipo]: ~60 empresas × ~200 KB ≈ 12 MB. Los más viejos se borran. */
export const MAX_REGISTROS = 60;

export interface Registro<T> { clave: string; valor: T; hasta: number; guardadoEn: number }

let abierta: Promise<IDBDatabase | null> | null = null;

const abrir = (): Promise<IDBDatabase | null> => {
  if (abierta) return abierta;
  abierta = new Promise((resolver) => {
    try {
      if (typeof indexedDB === 'undefined') { resolver(null); return; }
      const pet = indexedDB.open(BASE, VERSION);
      pet.onupgradeneeded = () => {
        const db = pet.result;
        if (!db.objectStoreNames.contains(TABLA)) db.createObjectStore(TABLA, { keyPath: 'clave' });
      };
      pet.onsuccess = () => resolver(pet.result);
      pet.onerror = () => resolver(null);
      pet.onblocked = () => resolver(null);
    } catch {
      resolver(null);
    }
  });
  return abierta;
};

const operacion = async <R,>(modo: IDBTransactionMode, fn: (t: IDBObjectStore) => IDBRequest<R>): Promise<R | null> => {
  const db = await abrir();
  if (!db) return null;
  return new Promise((resolver) => {
    try {
      const tx = db.transaction(TABLA, modo);
      const pet = fn(tx.objectStore(TABLA));
      pet.onsuccess = () => resolver(pet.result);
      pet.onerror = () => resolver(null);
      tx.onabort = () => resolver(null);
    } catch {
      resolver(null);
    }
  });
};

/** Valor guardado y todavía vigente (null si no hay, ya venció o no se puede leer). */
export const leerLocal = async <T,>(clave: string, ahora = Date.now()): Promise<Registro<T> | null> => {
  const r = await operacion<Registro<T> | undefined>('readonly', (t) => t.get(clave) as IDBRequest<Registro<T> | undefined>);
  if (!r || !(r.hasta > ahora)) return null;
  return r;
};

/** Guarda un valor hasta `hasta` (ms). Después borra los registros vencidos y, si sobran, los más viejos. */
export const guardarLocal = async <T,>(clave: string, valor: T, hasta: number, ahora = Date.now()): Promise<void> => {
  const ok = await operacion('readwrite', (t) => t.put({ clave, valor, hasta, guardadoEn: ahora } satisfies Registro<T>));
  if (ok === null) return;
  const todos = await operacion<Registro<unknown>[]>('readonly', (t) => t.getAll() as IDBRequest<Registro<unknown>[]>);
  if (!todos) return;
  const sobran = [
    ...todos.filter((r) => !(r.hasta > ahora)),
    ...todos.filter((r) => r.hasta > ahora).sort((a, b) => a.guardadoEn - b.guardadoEn).slice(0, Math.max(0, todos.filter((r) => r.hasta > ahora).length - MAX_REGISTROS)),
  ];
  for (const r of sobran) await operacion('readwrite', (t) => t.delete(r.clave));
};

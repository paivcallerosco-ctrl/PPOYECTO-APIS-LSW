// FIC: Cabeceras de contexto para TODA la PWA, sin tocar las páginas. Envuelve window.fetch: a cada petición a la API
// le agrega
//   x-broker   → broker elegido (alpaca | webull | ibkr). Excepción: /seguimiento va SIN x-broker, porque una
//                orden ya mandada se consulta en el broker donde se abrió.
//   x-database → base de datos elegida (supabase | mongo). La usan POST /auth (iniciar sesión), POST /registro
//                y /usuarios. Si la petición ya trae la cabecera, no se cambia.
// El selector de broker, el de base de datos y el registro viven ahora en la pantalla de login (LoginPage); aquí ya no
// se dibuja nada. Cambiar de broker recarga la página; cambiar de base aplica desde la siguiente petición.
// Se activa con UNA línea al inicio de main.tsx:  import './broker/instalar';
// FIC: Adds the x-broker and x-database headers to every API call. The selectors now live in the login page.
import { leerBroker, type BrokerId } from './broker';
import { baseActual } from './baseDatos';

const API: string = (import.meta.env.VITE_API_URL as string | undefined) || '/api/v2';
const broker: BrokerId = leerBroker();

const urlDe = (input: RequestInfo | URL): string =>
  typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
const esDeLaApi = (url: string) => url.startsWith(API) || url.includes('/api/v2/') || url.endsWith('/api/v2');
const esSeguimiento = (url: string) => /\/seguimiento(\?|$)/.test(url);

interface VentanaInstalada extends Window { __brokerInstalado?: boolean }
const w = window as VentanaInstalada;

if (!w.__brokerInstalado) {
  w.__brokerInstalado = true;

  const fetchOriginal = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = urlDe(input);
    if (!esDeLaApi(url)) return fetchOriginal(input, init);
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    if (!esSeguimiento(url) && !headers.has('x-broker')) headers.set('x-broker', broker);
    if (!headers.has('x-database')) headers.set('x-database', baseActual());
    if (input instanceof Request) return fetchOriginal(new Request(input, { ...init, headers }));
    return fetchOriginal(input, { ...init, headers });
  };
}

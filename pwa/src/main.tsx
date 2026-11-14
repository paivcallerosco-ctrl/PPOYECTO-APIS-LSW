import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/tokens.css';
import './styles/app.css';
//import StrategyScreenerPage from './pages/StrategyScreenerPage';
import { Formularios } from './components/Formularios';
import 'bootstrap/dist/css/bootstrap.min.css';

// FIC: En la PWA real esta página va en la ruta /screener de React Router v6. / Mount at /screener in the real PWA.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
      <Formularios/>
  </StrictMode>,
);

// FIC: Service worker solo en producción y servido por http(s): en "npm run dev" estorbaría la recarga en caliente y en
// el archivo único (build:html, file://) los navegadores no lo permiten.
if (import.meta.env.PROD && 'serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((e) => console.warn('No se pudo registrar el service worker:', e));
  });
}




import './broker/instalar'; // cabeceras x-broker y x-database en cada petición a la API
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/tokens.css';
import './styles/app.css';
import './styles/login.css';
import StrategyScreenerPage from './pages/StrategyScreenerPage';
import LoginPage from './pages/LoginPage';
import { useSesion } from './components/ApiRecomendaciones';

function App() {
  const sesion = useSesion();
  // Sin modo invitado: solo se ve la app con la sesión iniciada
  if (sesion) return <StrategyScreenerPage />;
  return <LoginPage />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// FIC: Service worker solo en producción y servido por http(s): en "npm run dev" estorbaría la recarga en caliente y en
// el archivo único (build:html, file://) los navegadores no lo permiten.
if (import.meta.env.PROD && 'serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((e) => console.warn('No se pudo registrar el service worker:', e));
  });
}
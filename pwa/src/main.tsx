import './broker/instalar'; // combo de broker (Alpaca / Webull / IBKR)
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/tokens.css';
import './styles/app.css';
import './styles/login.css';
import StrategyScreenerPage from './pages/StrategyScreenerPage';
import LoginPage from './pages/LoginPage';
import { EVENTO_IR_LOGIN, useSesion } from './components/ApiRecomendaciones';

const CLAVE_INVITADO = 'balines.invitado';

function App() {
  const sesion = useSesion();
  const [invitado, setInvitado] = useState(() => sessionStorage.getItem(CLAVE_INVITADO) === '1');

  // El botón "Iniciar sesión" de la barra superior regresa al login completo
  useEffect(() => {
    const irLogin = () => { sessionStorage.removeItem(CLAVE_INVITADO); setInvitado(false); };
    window.addEventListener(EVENTO_IR_LOGIN, irLogin);
    return () => window.removeEventListener(EVENTO_IR_LOGIN, irLogin);
  }, []);

  if (sesion || invitado) return <StrategyScreenerPage />;
  return <LoginPage onInvitado={() => { sessionStorage.setItem(CLAVE_INVITADO, '1'); setInvitado(true); }} />;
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
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/tokens.css';
import './styles/app.css';
import StrategyScreenerPage from './pages/StrategyScreenerPage';

// FIC: En la PWA real esta página va en la ruta /screener de React Router v6. / Mount at /screener in the real PWA.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <StrategyScreenerPage />
  </StrictMode>,
);

import React from 'react'
import ReactDOM from 'react-dom/client'
import './share/css/allPages.css'
//FIC: Add
import AppAllModules from './AppAllModules';
//FIC: For Redux
import { Provider } from "react-redux";
import store from './security/redux/store/store';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <Provider store={store}>
      <AppAllModules />
    </Provider>
  </React.StrictMode>,
);

// FIC: Service worker solo en producción y servido por http(s): en "npm run dev" estorbaría la recarga en caliente y en
// el archivo único (build:html, file://) los navegadores no lo permiten.
if (import.meta.env.PROD && 'serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((e) => console.warn('No se pudo registrar el service worker:', e));
  });
}
import app from './app';
import config from './config/config';
import './api/v2/services/brokers/webullLocal'; // sin llaves de Webull → servidor local de Webull
import { precalentarRecomendaciones } from './api/v2/services/recomendaciones.service';
app.listen(app.get('port'), () => {
  // Recomendaciones listas en memoria desde que arranca (ver recomendaciones.service.js → precalentarRecomendaciones)
  setTimeout(precalentarRecomendaciones, 2000);
});
console.log(`API v2 (actual): http://${config.HOST}:${app.get('port')}/api/v2`);
console.log(
  `Server is running on: http://${config.HOST}:${app.get('port')}${
    config.API_URL
  }`
);
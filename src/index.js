import app from './app';
import config from './config/config';
import './api/v2/services/brokers/webullSimulado'; // sin llaves de Webull → Webull simulado
app.listen(app.get('port'));
console.log(`API v2 (actual): http://${config.HOST}:${app.get('port')}/api/v2`);
console.log(
  `Server is running on: http://${config.HOST}:${app.get('port')}${
    config.API_URL
  }`
);
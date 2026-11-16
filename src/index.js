import app from './app';
import config from './config/config';
import './api/v1/services/brokers/webullSimulado'; // sin llaves de Webull → Webull simulado
app.listen(app.get('port'));
console.log(
  `Server is running on: http://${config.HOST}:${app.get('port')}${
    config.API_URL
  }`
);
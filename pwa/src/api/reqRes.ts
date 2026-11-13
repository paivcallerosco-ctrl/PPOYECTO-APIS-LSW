//Cliente de Axios para la API de práctica https://reqres.in (nota 4.6).
import axios from 'axios';

export const reqRespApi = axios.create({
  baseURL: 'https://reqres.in/api',
  timeout: 10000,
});

export default reqRespApi;
//Cliente de Axios para la API de práctica https://reqres.in (nota 4.6).
//reqres.in ahora pide una llave gratuita en la cabecera x-api-key; sin ella responde 401 "Missing API key".
import axios from 'axios';

export const reqRespApi = axios.create({
  baseURL: 'https://reqres.in/api',
  timeout: 10000,
  headers: { 'x-api-key': 'reqres-free-v1' }, // llave pública gratuita de reqres.in
});

export default reqRespApi;

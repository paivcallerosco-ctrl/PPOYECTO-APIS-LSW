// Ayudas compartidas de las pruebas de INTEGRACIÓN: peticiones HTTP reales contra el servidor ("npm run dev" en
// http://localhost:3020) que recorren routes → controllers → services → modelos → MongoDB.
//
// Token: las rutas que guardan piden Authorization: Bearer. Las pruebas firman un token con el JWT_SECRET de tu .env
// (el mismo con el que el servidor los verifica). Si no hay JWT_SECRET, esas pruebas se saltan con un aviso.
// Ninguna prueba de integración manda órdenes a Alpaca.
import jwt from 'jsonwebtoken';
import config from '../../src/config/config.js';

export const API = 'http://localhost:3020/api/v2';

export const TOKEN = config.JWT_SECRET
    ? jwt.sign({ sub: 'pruebas-integracion', email: 'pruebas@integracion', nombre: 'Pruebas de integración', db: 'supabase' },
        config.JWT_SECRET, { algorithm: 'HS256', expiresIn: '30m' })
    : null;

// Petición HTTP real. Manda el token salvo que se pida sinToken.
export const pedir = async (ruta, { method = 'GET', body, sinToken = false, cabeceras = {} } = {}) => {
    const res = await fetch(`${API}${ruta}`, {
        method,
        headers: {
            ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
            ...(!sinToken && TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}),
            ...cabeceras,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    const texto = await res.text();
    let json = null;
    try { json = JSON.parse(texto); } catch { /* no es JSON */ }
    return { status: res.status, json, texto, headers: res.headers };
};

// Salta la prueba si el servidor no tiene MongoDB conectado o si no hay JWT_SECRET para firmar el token
export const listoParaGuardar = async (t) => {
    if (!TOKEN) {
        t.skip('Falta JWT_SECRET en el .env: no se puede firmar el token para las rutas que guardan.');
        return false;
    }
    try {
        const res = await fetch(`${API}/health`);
        if (res.status === 200) return true;
    } catch { /* servidor apagado: abajo se salta con aviso */ }
    t.skip('MongoDB no está conectado (/health no responde 200) o el servidor no está corriendo.');
    return false;
};

export const enDias = (d) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);

// Monitoreo de la API: Métricas en formato Prometheus
import crypto from 'node:crypto';
import mongoose from 'mongoose';

const BUCKETS_SEG = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];
const inicio = Date.now();
const peticiones = new Map();
const duraciones = new Map();

const rutaDe = (req) => {
    if (!req.route) return 'sin_ruta';
    const ruta = String(req.route.path);
    if (req.baseUrl) return `${req.baseUrl}${ruta === '/' ? '' : ruta}` || '/';
    return req.originalUrl.split('?')[0]; // Fallback para errores
};

export const monitoreo = (req, res, next) => {
    const t0 = process.hrtime.bigint();
    const id = req.get('x-request-id') || crypto.randomUUID();
    req.id = id;
    res.setHeader('x-request-id', id);

    res.on('finish', () => {
        const seg = Number(process.hrtime.bigint() - t0) / 1e9;
        const ruta = rutaDe(req);
        const metodo = req.method;

        const kP = `${metodo}|${ruta}|${res.statusCode}`;
        peticiones.set(kP, (peticiones.get(kP) || 0) + 1);

        const kD = `${metodo}|${ruta}`;
        const h = duraciones.get(kD) || { buckets: BUCKETS_SEG.map(() => 0), suma: 0, n: 0 };
        BUCKETS_SEG.forEach((limite, i) => { if (seg <= limite) h.buckets[i] += 1; });
        h.suma += seg;
        h.n += 1;
        duraciones.set(kD, h);
    });
    next();
};

export const renderPrometheus = () => {
    const l = [];
    l.push('# HELP http_requests_total Peticiones HTTP atendidas.');
    l.push('# TYPE http_requests_total counter');
    for (const [k, n] of peticiones) {
        const [metodo, ruta, status] = k.split('|');
        l.push(`http_requests_total{method="${metodo}",route="${ruta}",status="${status}"} ${n}`);
    }
    
    l.push('# HELP process_uptime_seconds Segundos desde que arrancó el proceso.');
    l.push('# TYPE process_uptime_seconds gauge');
    l.push(`process_uptime_seconds ${Math.round((Date.now() - inicio) / 1000)}`);
    
    l.push('# HELP mongodb_up 1 si Mongoose está conectado a MongoDB.');
    l.push('# TYPE mongodb_up gauge');
    l.push(`mongodb_up ${mongoose.connection.readyState === 1 ? 1 : 0}`);
    
    return `${l.join('\n')}\n`;
};

export const resumenUso = () => {
    const porEndpoint = {};
    for (const [k, n] of peticiones) {
        const [metodo, ruta, status] = k.split('|');
        const e = (porEndpoint[`${metodo} ${ruta}`] ||= { peticiones: 0, errores_4xx: 0, errores_5xx: 0 });
        e.peticiones += n;
        if (status.startsWith('4')) e.errores_4xx += n;
        if (status.startsWith('5')) e.errores_5xx += n;
    }
    return { desde: new Date(inicio).toISOString(), total_peticiones: Object.values(porEndpoint).reduce((a, e) => a + e.peticiones, 0), por_endpoint: porEndpoint };
};
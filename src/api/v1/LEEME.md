# src/api/v1 — versión anterior (de adorno)

Esta carpeta es la **versión 1** de la API tal como estaba antes del 17 de noviembre de 2026.
**Su código ya no se ejecuta.** Todo lo actual está en `src/api/v2` y se sirve en `/api/v2`.

De la v1 solo siguen vivos (y hasta esos usan el código de v2):

| Ruta | Archivo que la monta |
| :--- | :--- |
| `GET /api/v1` (bienvenida) | `src/app.js` |
| `/api/v1/api-docs` (Swagger v1) | `src/api/v1/docs/swagger.js` |
| `GET /api/v1/health` | `src/api/v1/routes/index.js` → `src/api/v2/routes/health.routes.js` |
| `POST /api/v1/auth`, `GET /api/v1/auth/yo` | `src/api/v1/routes/index.js` → `src/api/v2/routes/auth.routes.js` |

Cualquier otra ruta de `/api/v1` responde **404** con el aviso "Ahora está en /api/v2/...".

**Si vas a cambiar algo, cámbialo en `src/api/v2`.** Lo que edites aquí no tiene efecto.

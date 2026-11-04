## 📊 Evidencia de SDD (Desarrollo guiado por especificaciones)

| Componente / API | Implementado con IA | Optimizado Manualmente (Refactor) |
| :--- | :--- | :--- |
| **Motor F0** (`valuar.js`) | Fórmulas BS y Binomial básicas. | Se agregaron dividendos (`q`), validación de `p∈[0,1]`, y precisión `cdfNormal`. |
| **Multi-pierna** (`multipierna.js`) | Cruce de patas CALL/PUT. | Búsqueda de breakevens por bisección, griegas netas y `RangeError` para HTTP 400. |
| **The Wheel** (`wheel.service.js`) | Estructura de crear/avanzar el ciclo. | Transacciones Mongoose (evita datos huérfanos), costo base ajustado y validación de strikes. |
| **Gamma Scalping** (`gammaScalping.service.js`) | Endpoint de análisis inicial. | Se validó el body vacío (devolvía 500) y se usó `conMotor` para 400. |
| **Recomendaciones** (`recomendaciones.service.js`) | Consulta en vivo a Alpaca. | Sistema de caché en memoria (cada 5 min) y filtro por poder de compra. |

# 📈 Options Quant API

API RESTful desarrollada en Node.js y Express para la valuación de opciones financieras, gestión de estrategias (The Wheel, PMCC, Ratio Spread, Gamma Scalping) y conexión con el broker **Alpaca** (Paper Trading).

## 🚀 Tecnologías y Arquitectura
- **Backend:** Node.js, Express, Babel (ES6).
- **Bases de Datos:** MongoDB Atlas (Mongoose) y PostgreSQL (Supabase).
- **Motor Cuantitativo:** Implementación propia de Black-Scholes, Griegas, Binomial CRR y Volatilidad Implícita.
- **Metodología:** Spec-Driven Development (OpenSpec).
- **Broker:** Alpaca API (Paper Trading).

---

## ⚙️ Instalación y Configuración

1. **Clona el repositorio e instala las dependencias:**
   ```bash
   git clone <URL_DE_TU_REPOSITORIO>
   cd PPOYECTO-APIS-LSW
   npm install
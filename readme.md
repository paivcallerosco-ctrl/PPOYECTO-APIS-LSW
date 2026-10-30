## 📊 Evidencia de SDD (Desarrollo guiado por especificaciones)

| Componente / API | Implementado con IA | Optimizado Manualmente (Refactor) |
| :--- | :--- | :--- |
| **Motor F0** (`valuar.js`) | Fórmulas BS y Binomial básicas. | Se agregaron dividendos (`q`), validación de `p∈[0,1]`, y precisión `cdfNormal`. |
| **Multi-pierna** (`multipierna.js`) | Cruce de patas CALL/PUT. | Búsqueda de breakevens por bisección, griegas netas y `RangeError` para HTTP 400. |
| **The Wheel** (`wheel.service.js`) | Estructura de crear/avanzar el ciclo. | Transacciones Mongoose (evita datos huérfanos), costo base ajustado y validación de strikes. |
| **Gamma Scalping** (`gammaScalping.service.js`) | Endpoint de análisis inicial. | Se validó el body vacío (devolvía 500) y se usó `conMotor` para 400. |
| **Recomendaciones** (`recomendaciones.service.js`) | Consulta en vivo a Alpaca. | Sistema de caché en memoria (cada 5 min) y filtro por poder de compra. |
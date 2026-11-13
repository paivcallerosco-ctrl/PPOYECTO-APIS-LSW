# Spec: Recomendaciones con noticias e indicadores

## Purpose
Entregar, sin que el usuario capture nada, las 5 mejores empresas para cada estrategia con datos del momento (Alpaca), ajustadas
por noticias (Benzinga vía Alpaca) y análisis técnico. Código: `services/recomendaciones.service.js`, `services/noticias.service.js`,
`quant/indicadores.js` y un recomendador por estrategia (`*Recomendar.service.js`).

## Requirements

### Requirement: Tres modos de uso
`GET /recomendaciones` SHALL funcionar en tres modos:
- LIBRE (sin parámetros): las 5 mejores empresas de cada estrategia (`wheel`, `pmcc`, `ratio_backspread`, `gamma_scalping`).
- ESTRATEGIA (`?estrategia=`): solo esa estrategia; acepta alias (`gamma`, `ratio`, `backspread`, `the_wheel`).
- EMPRESA (`?ticker=`): qué estrategias le quedan a una empresa y por qué las demás no.
Una estrategia o un ticker inválidos SHALL dar 400; un ticker sin precio, 404.

#### Scenario: Estrategia desconocida
- **WHEN** el usuario pide `?estrategia=condor`
- **THEN** el sistema responde 400 con la lista de estrategias válidas.

### Requirement: Datos del momento en memoria
El sistema SHALL descargar una sola vez por actualización el universo (etiqueta `sp500_universo` o la lista de respaldo, hasta 60),
precios, barras diarias, poder de compra y noticias de 72 h, y guardar el resultado en memoria 5 minutos con el mercado abierto y 60
minutos con el mercado cerrado. Si los datos están viejos SHALL responder con lo guardado y actualizar en segundo plano. Si falla una
estrategia, las demás SHALL responder igual. `?refrescar=true` SHALL forzar un cálculo nuevo.

### Requirement: Clasificación de noticias
Cada noticia SHALL clasificarse por palabras clave en eventos con peso (DIRECTIVOS, RESULTADOS, LEGAL y FUSIONES pesan 3; CALIFICACION y
PRODUCTO pesan 1) y tono (positivo, negativo o neutro). Lo de las últimas 24 h pesa el doble. El nivel de la empresa SHALL ser ALTO
(un evento fuerte en 24 h o intensidad ≥ 6), MEDIO (intensidad ≥ 2), BAJO o SIN_NOTICIAS.

#### Scenario: Evento fuerte reciente
- **WHEN** una empresa tiene una noticia del CEO publicada hace 3 horas
- **THEN** su nivel es ALTO.

### Requirement: Efecto de las noticias en cada estrategia
Las estrategias que venden volatilidad SHALL bajar o descartarse con noticias y las que la compran SHALL subir:
- ALTO: Wheel y Ratio se descartan; PMCC baja (×0.7); Gamma Scalping y Backspread suben (×1.3).
- MEDIO: Wheel con tono negativo se descarta; Wheel, Ratio y PMCC bajan (×0.85); Gamma y Backspread suben (×1.1).
- SIN_NOTICIAS: Gamma Scalping y Backspread bajan (×0.9), porque la acción probablemente se mueva poco.

### Requirement: Efecto del análisis técnico
Con RSI 14, MACD 12/26/9, EMA 20, Bollinger 20/2 y ADX 14 de las mismas barras, una tendencia bajista fuerte (ADX ≥ 25) SHALL descartar el
Wheel y bajar el PMCC (×0.7); una alcista fuerte SHALL subir Wheel y PMCC (×1.1). Con pocos datos SHALL marcarse como degradado sin
inventar valores.

### Requirement: Recomendación del Wheel
Para el Wheel SHALL proponerse el put real de la cadena con delta ≈ 0.30 a 30-45 días que quepa en el poder de compra, descartando las
empresas con volatilidad mayor a 80%, y ordenar por rendimiento anualizado ajustado por noticias y técnico.

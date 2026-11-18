// =====================================================================================================
// ARCHIVO: quant/parametrosIndicadores.js  →  CUÁNTAS VELAS SE PIDEN PARA LOS INDICADORES
// QUÉ: dos números que usan /indicadores y /recomendaciones, para que los dos calculen con la misma historia.
// =====================================================================================================
// Misma ventana histórica para /indicadores y /recomendaciones.
// El indicador sigue calculándose con el cierre de la última barra diaria,
// no con el último spot (que puede ser intradía y/o de otra hora).
// BARRAS_INDICADORES = 200 velas diarias (más o menos 9 meses de bolsa). [Equipo]
//   POR QUÉ 200: el MACD necesita 35 velas y el ADX 29 como mínimo; con 200 los suavizados de Wilder
//   y las EMAs ya se "asentaron" y el valor no depende de dónde empezó la serie.
export const BARRAS_INDICADORES = 200;
// DIAS_CALENDARIO_INDICADORES = 300 días de calendario hacia atrás para pedirle al broker.
//   POR QUÉ 300 y no 200: el calendario incluye sábados, domingos y días festivos sin bolsa.
//   Un año tiene unos 252 días de bolsa en 365 de calendario (≈ 69%); 300 × 0.69 ≈ 207 velas, o sea, alcanza para 200.
export const DIAS_CALENDARIO_INDICADORES = 300;

// Misma ventana histórica para /indicadores y /recomendaciones.
// El indicador sigue calculándose con el cierre de la última barra diaria,
// no con el último spot (que puede ser intradía y/o de otra hora).
export const BARRAS_INDICADORES = 200;
export const DIAS_CALENDARIO_INDICADORES = 300;

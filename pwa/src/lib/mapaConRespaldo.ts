/** Respaldo del mapa: no mezcla brokers ni inventa precios cuando Alpaca falla. */
export type BrokerMapa = 'alpaca' | 'webull';
export interface MapaIdentificado {
  broker: string;
  fuente?: string;
  aviso_proveedor?: string;
}

export async function mapaConRespaldo<T extends MapaIdentificado>(
  pedir: (broker: BrokerMapa) => Promise<T>,
  cancelado: () => boolean = () => false,
): Promise<T> {
  try {
    return await pedir('alpaca');
  } catch (errorAlpaca) {
    if (cancelado() || (errorAlpaca as Error).name === 'AbortError') throw errorAlpaca;
    const mensajeAlpaca = (errorAlpaca as Error).message;
    try {
      const datos = await pedir('webull');
      if (datos.broker !== 'webull') throw new Error('El mapa de respaldo no identificó a Webull como su broker.');
      return {
        ...datos,
        aviso_proveedor: `Alpaca no está disponible (${mensajeAlpaca}). El mapa usa ${datos.fuente ?? 'Webull'} como respaldo.`,
      };
    } catch (errorWebull) {
      if (cancelado() || (errorWebull as Error).name === 'AbortError') throw errorWebull;
      throw new Error(`No se pudo obtener el mapa. Alpaca: ${mensajeAlpaca}. Webull: ${(errorWebull as Error).message}.`);
    }
  }
}

//Modelo de lo que regresa reqres.in y funciones JSON ↔ objeto.
export interface Usuario {
  id: number;
  email: string;
  first_name: string;
  last_name: string;
  avatar: string;
}

/** Respuesta de GET /users?page=N */
export interface ReqRespUsuarioListado {
  page: number;
  per_page: number;
  total: number;
  total_pages: number;
  data: Usuario[];
}

// Función para convertir JSON en objeto de usuario
export function toReqRespUsuarioListado(json: string): ReqRespUsuarioListado {
  return JSON.parse(json) as ReqRespUsuarioListado;
}

// Función para convertir objeto de usuario a JSON
export function reqRespUsuarioListadoToJson(value: ReqRespUsuarioListado): string {
  return JSON.stringify(value, null, 2);
}

// Definición de estructura esperada
export const typeMap = {
  Usuario: { id: 0, email: '', first_name: '', last_name: '', avatar: '' } satisfies Usuario,
};

export default { toReqRespUsuarioListado, reqRespUsuarioListadoToJson };
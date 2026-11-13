// FIC: Custom hook. Carga los usuarios y controla la página; el componente Usuarios solo dibuja.
import { useEffect, useRef, useState } from 'react';
import reqRespApi from '../api/reqRes';
import type { ReqRespUsuarioListado, Usuario } from '../interfaces/reqResp';

export const useUsuarios = () => {
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);
  const [cargando, setCargando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const ficRefPage = useRef(1);

  // FIC: llamado de la API con la página actual (nota 4.7)
  const ficFnCargaUsuarios = async () => {
    setCargando(true);
    setAviso(null);
    await reqRespApi
      .get<ReqRespUsuarioListado>('/users', { params: { page: ficRefPage.current } })
      .then((resp) => {
        if (resp.data.data.length > 0) {
          setUsuarios(resp.data.data);
        } else {
          // Sin registros: regresa a la página que sí tenía datos para que "Anterior" siga funcionando
          ficRefPage.current--;
          setAviso('No hay más registros');
        }
      })
      .catch((err) => {
        console.log(err);
        setAviso(`No se pudo consultar reqres.in: ${err.message}`);
      })
      .finally(() => setCargando(false));
  };

  useEffect(() => {
    // FIC: llamar función de carga de usuarios.
    ficFnCargaUsuarios();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // funciones
  const ficFnPaginaSiguiente = () => {
    ficRefPage.current++;
    ficFnCargaUsuarios();
  };
  const ficFnPaginaAnterior = () => {
    if (ficRefPage.current > 1) {
      ficRefPage.current--;
      ficFnCargaUsuarios();
    }
  };

  return {
    usuarios,
    cargando,
    aviso,
    // para no exponer la función
    // ficFnCargaUsuarios,
    ficFnPaginaAnterior,
    ficFnPaginaSiguiente,
    ficRefPage,
  };
};

export default useUsuarios;
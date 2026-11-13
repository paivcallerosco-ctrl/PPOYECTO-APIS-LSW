// FIC: Formulario de Usuarios (notas 4.6 a 4.8). La lógica está en el hook useUsuarios.
import type { Usuario } from '../interfaces/reqResp';
import { useUsuarios } from '../hooks/useUsuarios';

export const Usuarios = () => {
  const { usuarios, cargando, aviso, ficFnPaginaSiguiente, ficFnPaginaAnterior, ficRefPage } = useUsuarios();

  const renderItem = (usuario: Usuario) => (
    <tr key={usuario.id.toString()}>
      <td><img src={usuario.avatar} alt={usuario.first_name} style={{ width: 50, borderRadius: 100 }} /></td>
      <td>{usuario.first_name} {usuario.last_name}</td>
      <td>{usuario.email}</td>
    </tr>
  );

  return (
    <section className="panel clase" aria-label="Usuarios de reqres.in">
      <h3>Usuarios <small className="muted">· GET https://reqres.in/api/users?page={ficRefPage.current}</small></h3>
      <table className="table">
        <thead>
          <tr><th>Avatar</th><th>Nombre</th><th>Email</th></tr>
        </thead>
        <tbody>
          {usuarios.length > 0
            ? usuarios.map((ficArgUsuario) => renderItem(ficArgUsuario))
            : <tr><td colSpan={3} className="muted">{cargando ? 'Cargando usuarios...' : 'Sin usuarios'}</td></tr>}
        </tbody>
      </table>
      {aviso && <p className="api-msg warn" role="status">{aviso}</p>}
      <button className="btn btn-primary" onClick={ficFnPaginaAnterior} disabled={cargando || ficRefPage.current <= 1}>
        Anterior
      </button>
      &nbsp;
      <button className="btn btn-primary" onClick={ficFnPaginaSiguiente} disabled={cargando}>
        Siguiente
      </button>
      <span className="muted" style={{ marginLeft: 12, fontSize: 12 }}>Página {ficRefPage.current}</span>
    </section>
  );
};

export default Usuarios;
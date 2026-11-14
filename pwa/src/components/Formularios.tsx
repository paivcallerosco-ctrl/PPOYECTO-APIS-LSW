
import { useForm } from "../hooks/useForm";

export const Formularios = () => {

const { email, password, onChange } = useForm({
    email: 'Pruebas@test.com',
    password: 'InAllPassword'
});

    return (
        <>
            <h3>
                Formularios
            </h3>

            <input
                type="text"
                className="form-control"
                placeholder="Email"
                value={email}
                onChange={({ target }) => onChange(target.value, 'email')}
            />

            <input
                type="text"
                className="form-control mt-2 mb-2"
                placeholder="Password"
                value={password}
                onChange={({ target }) => onChange(target.value, 'password')}
            />

            <code>
                <pre>
                    {JSON.stringify({email,password},null, 2)}
                </pre>
            </code>
        </>
    );
};

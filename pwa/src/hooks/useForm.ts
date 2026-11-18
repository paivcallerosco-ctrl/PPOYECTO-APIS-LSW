
import { useState } from "react";

type FormValues = {
    email: string;
    password: string;
};

export const useForm = (initialState: FormValues) => {
    const [state, setState] = useState<FormValues>(initialState);

    const onChange = (value: string, campo: keyof FormValues) => {
        setState({
            ...state,
            [campo]: value,
        });
    };

    return {
        ...state,
        formulario: state,
        onChange,
    };
};

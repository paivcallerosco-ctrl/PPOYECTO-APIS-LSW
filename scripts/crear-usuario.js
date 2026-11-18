// Crea (o le cambia la contraseña a) un usuario para iniciar sesión en POST /auth y en la PWA.
// Hace falta porque POST /usuarios pide token: sin un primer usuario no hay forma de sacar el token.
// La contraseña se guarda cifrada con bcrypt (igual que POST /usuarios); nunca en texto plano.
//
// Uso (desde la raíz del proyecto, con el .env configurado):
//   npm run crear:usuario -- --nombre="Luis" --email=admin@wheel.com --password=MiClave123
//   npm run crear:usuario -- --email=admin@wheel.com --password=OtraClave --actualizar   → cambia la contraseña
//   npm run crear:usuario -- ... --mongo        → en MongoDB (para iniciar sesión con la cabecera x-database: mongo)
// Sin --mongo va a la tabla "usuarios" de Supabase (la que usa el login por defecto).
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import config from '../src/config/config.js';
import { getSupabase } from '../src/config/supabase.config.js';
import UsuarioMongo from '../src/api/v2/models/usuario.js';

const argumento = (nombre) => {
    const a = process.argv.find((x) => x.startsWith(`--${nombre}=`));
    return a ? a.slice(nombre.length + 3).replace(/^["']|["']$/g, '') : null;
};

// Mismas reglas que POST /usuarios
const validar = ({ nombre, email, password, actualizar }) => {
    const errores = [];
    if (!actualizar && !nombre) errores.push('Falta --nombre="Tu nombre".');
    if (!email || !/^\S+@\S+\.\S+$/.test(email)) errores.push('Falta --email=correo@dominio.com (o no tiene formato de correo).');
    if (!password || String(password).length < 6) errores.push('Falta --password=... (mínimo 6 caracteres).');
    return errores;
};

const enSupabase = async ({ nombre, email, hash, actualizar }) => {
    const db = getSupabase();
    const { data: existe, error: e1 } = await db.from('usuarios').select('id').eq('email', email).maybeSingle();
    if (e1) throw e1;
    if (existe && !actualizar) return { yaExiste: true };
    if (!existe && actualizar) return { noExiste: true };
    const { error } = existe
        ? await db.from('usuarios').update({ password_hash: hash, ...(nombre ? { nombre } : {}) }).eq('id', existe.id)
        : await db.from('usuarios').insert({ nombre, email, password_hash: hash });
    if (error) throw error;
    return { listo: existe ? 'actualizado' : 'creado' };
};

const enMongo = async ({ nombre, email, hash, actualizar }) => {
    await mongoose.connect(config.CONNECTION_STRING, { dbName: config.DATABASE, serverSelectionTimeoutMS: 15000 });
    try {
        const existe = await UsuarioMongo.findOne({ email });
        if (existe && !actualizar) return { yaExiste: true };
        if (!existe && actualizar) return { noExiste: true };
        if (existe) {
            existe.password = hash;
            if (nombre) existe.nombre = nombre;
            await existe.save();
            return { listo: 'actualizado' };
        }
        await UsuarioMongo.create({ nombre, email, password: hash });
        return { listo: 'creado' };
    } finally {
        await mongoose.disconnect();
    }
};

const main = async () => {
    const datos = {
        nombre: argumento('nombre'),
        email: (argumento('email') ?? '').trim().toLowerCase(),
        password: argumento('password'),
        actualizar: process.argv.includes('--actualizar'),
    };
    const mongo = process.argv.includes('--mongo');
    const errores = validar(datos);
    if (errores.length) {
        console.error(errores.join('\n'));
        console.error('\nEjemplo: npm run crear:usuario -- --nombre="Luis" --email=admin@wheel.com --password=MiClave123');
        process.exitCode = 1;
        return;
    }

    const hash = await bcrypt.hash(String(datos.password), 10);
    const donde = mongo ? 'MongoDB' : 'Supabase';
    const r = await (mongo ? enMongo : enSupabase)({ ...datos, hash });

    if (r.yaExiste) {
        console.error(`Ya existe un usuario con ${datos.email} en ${donde}. Para cambiarle la contraseña agrega --actualizar.`);
        process.exitCode = 1;
    } else if (r.noExiste) {
        console.error(`No existe ${datos.email} en ${donde}: quita --actualizar para crearlo (y agrega --nombre).`);
        process.exitCode = 1;
    } else {
        console.log(`Usuario ${r.listo} en ${donde}: ${datos.email}`);
        console.log(`Ya puedes iniciar sesión con ese correo y contraseña${mongo ? ' (con la cabecera x-database: mongo)' : ''}.`);
    }
};

main().catch((error) => {
    const msg = String(error?.message ?? error);
    console.error(`No se pudo guardar el usuario: ${msg}`);
    if (/row-level security|permission denied|42501/i.test(msg)) {
        console.error('Supabase no deja insertar con esta llave (RLS). Usa la service_role key en SUPABASE_KEY del .env, '
            + 'o crea el usuario desde el panel de Supabase (ver readme, sección "Crear un usuario").');
    }
    process.exitCode = 1;
});
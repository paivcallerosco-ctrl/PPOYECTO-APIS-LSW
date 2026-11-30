# Cómo correr el proyecto desde cero — paso a paso

**Proyecto:** PPOYECTO-APIS-LSW (backend Express + PWA de React)
**Sistema:** Windows 10/11 con PowerShell (la terminal integrada de VS Code sirve igual).

**Orden general:**
Programas → **Git (clonar y actualizar el repositorio)** → `npm install` → cuenta de MongoDB → cuenta de Supabase →
cuenta de Alpaca → Webull (simulado, sin cuenta) → `.env` con los datos de cada cuenta → `npm run dev` → `npm run pwa` → crear tu cuenta en el proyecto → revisar.

**Dónde se hace cada paso** (viene marcado al inicio de cada uno):

| Marca | Dónde |
| :--- | :--- |
| **[VS Code · Terminal]** | La terminal de Visual Studio Code (**Terminal → New Terminal**), dentro de la carpeta del proyecto |
| **[VS Code · Editor]** | Un archivo abierto en Visual Studio Code (por ejemplo el `.env`) |
| **[VS Code]** | Visual Studio Code: panel de archivos (izquierda) o abrir el proyecto |
| **[PowerShell]** | La terminal de Windows (antes de tener el proyecto abierto en VS Code) |
| **[Navegador]** | Chrome, Edge, etc. (páginas de MongoDB, Supabase, Alpaca, Webull o la PWA) |
| **[Windows]** | Instaladores o programas de Windows |

> Desde el paso 18 en adelante, **todos los comandos se escriben en la terminal de VS Code**.

---

## Parte A. Instalar los programas (pasos 1 a 8) — Navegador y Windows

1. **[Navegador]** Abre https://nodejs.org en el navegador.
2. **[Navegador]** Descarga el instalador de **Node.js** versión **22 o 24 (LTS)** para Windows (`.msi`).
3. **[Windows]** Ejecuta el instalador y deja todas las opciones como vienen (*Next* → *Next* → *Install*). Esto instala también `npm`.
4. **[Navegador]** Abre https://git-scm.com/download/win y descarga **Git para Windows**.
5. **[Windows]** Ejecuta el instalador de Git y deja las opciones como vienen.
6. **[Navegador]** **[Windows]** Descarga e instala **Visual Studio Code** desde https://code.visualstudio.com (recomendado para editar y abrir terminales).
7. **[Windows]** **Cierra todas las terminales** que tengas abiertas y abre una nueva (PowerShell) para que reconozca los programas nuevos.
8. **[PowerShell]** Revisa que todo quedó instalado; cada comando debe mostrar un número de versión:

   ```powershell
   node -v      # debe decir v22.x.x o v24.x.x (mínimo v20)
   npm -v
   git --version
   ```

   Si alguno dice *"no se reconoce como un comando"*, repite su instalación y vuelve al paso 7.

---

## Parte B. Git: clonar y actualizar el repositorio (pasos 9 a 18) — PowerShell, al final se abre VS Code

9. **[PowerShell]** Configura tu nombre en Git (solo la primera vez en esa computadora):

   ```powershell
   git config --global user.name "Tu Nombre"
   ```

10. **[PowerShell]** Configura tu correo en Git (el mismo de tu cuenta de GitHub):

    ```powershell
    git config --global user.email "tu_correo@ejemplo.com"
    ```

11. **[Navegador]** Pide al dueño del repositorio que te agregue como **colaborador** en GitHub (el repositorio es privado) y acepta la invitación que te llega al correo.
12. **[PowerShell]** Crea la carpeta donde vas a guardar el proyecto y entra a ella:

    ```powershell
    mkdir C:\proyectos
    cd C:\proyectos
    ```

13. **[PowerShell]** **Clona el repositorio** (baja una copia completa del proyecto):

    ```powershell
    git clone https://github.com/paivcallerosco-ctrl/PPOYECTO-APIS-LSW.git
    ```

    Si te pide iniciar sesión, usa tu cuenta de GitHub en la ventana que se abre.
14. **[PowerShell]** Entra a la carpeta del proyecto:

    ```powershell
    cd PPOYECTO-APIS-LSW
    ```

15. **[PowerShell]** Revisa en qué rama estás (debe decir `main`):

    ```powershell
    git branch
    ```

    Si no estás en `main`: `git checkout main`.
16. **[PowerShell]** **Actualiza el repositorio** para tener lo último que subió el equipo:

    ```powershell
    git pull origin main
    ```

    Debe decir `Already up to date.` o mostrar los archivos que bajó.
17. **[PowerShell]** Revisa que no haya cambios pendientes:

    ```powershell
    git status
    ```

    Debe decir `nothing to commit, working tree clean`.
    Si en otro momento `git pull` dice que tus cambios se perderían: `git stash` → `git pull origin main` → `git stash pop`.
18. **[PowerShell]** → **[VS Code]** Abre el proyecto en VS Code (desde la misma terminal):

    ```powershell
    code .
    ```

    En VS Code abre una terminal con **Terminal → New Terminal** (debe estar en la carpeta `PPOYECTO-APIS-LSW`).

---

## Parte C. `npm install`: instalar las dependencias (pasos 19 a 23) — en VS Code

> Esto va **antes** de correr cualquier cosa. Sin esto, `npm run dev` falla.

19. **[VS Code · Terminal]** En la terminal, estando en la raíz del proyecto (donde está `package.json`), instala las dependencias del **backend**:

    ```powershell
    npm install
    ```

    Tarda unos minutos. Al final puede decir *"X vulnerabilities"*: es normal, **no** corras `npm audit fix --force`.
20. **[VS Code]** (panel de archivos) Revisa que se creó la carpeta `node_modules` en la raíz del proyecto.
21. **[VS Code · Terminal]** Instala las dependencias de la **PWA** (la pantalla, carpeta `pwa`):

    ```powershell
    npm run pwa:instalar
    ```

    (Es lo mismo que `cd pwa` → `npm install` → `cd ..`.)
22. **[VS Code]** (panel de archivos) Revisa que se creó la carpeta `pwa\node_modules`.
23. **[VS Code · Terminal]** Si alguno de los dos falló con errores en rojo, borra la carpeta `node_modules` correspondiente y repite el paso 19 o 21.

---

## Parte D. Cuenta de MongoDB Atlas (pasos 24 a 35) — en el Navegador

> MongoDB guarda tus posiciones, órdenes, empresas y tu usuario (si eliges MongoDB en el login).

24. **[Navegador]** Abre https://www.mongodb.com/cloud/atlas y da clic en **Try Free / Sign Up**.
25. **[Navegador]** Crea tu cuenta (con correo o con Google) y confirma tu correo.
26. **[Navegador]** Cuando te pida crear un cluster, elige el plan **M0 (Free)**, cualquier proveedor y la región más cercana, y da **Create Deployment**.
27. **[Navegador]** En el menú izquierdo entra a **Database Access** → **Add New Database User**.
28. **[Navegador]** Escribe un usuario, por ejemplo `balines`.
29. **[Navegador]** Escribe una contraseña **sin** `@`, `/`, `:`, `#` ni espacios (rompen la conexión) y **anótala**.
30. **[Navegador]** En *Database User Privileges* elige **Read and write to any database** → **Add User**.
31. **[Navegador]** En el menú izquierdo entra a **Network Access** → **Add IP Address** → **Add Current IP Address** → **Confirm**.
    (Para desarrollo también puedes poner `0.0.0.0/0`, que permite cualquier IP.)
32. **[Navegador]** En el menú izquierdo entra a **Database / Clusters** y da clic en **Connect** en tu cluster.
33. **[Navegador]** Elige **Drivers** y copia la cadena de conexión. Se ve así:
    `mongodb+srv://balines:<db_password>@cluster0.xxxxx.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0`
34. **[Windows]** (Bloc de notas) En un bloc de notas, cambia `<db_password>` por tu contraseña del paso 29 (sin los `< >`). **Anota la cadena completa.**
35. **[Navegador]** Decide el **nombre de la base** (por ejemplo `balines`) y anótalo. Se crea solo la primera vez que el backend guarda algo.

**Datos que te llevas para el `.env`:** cadena de conexión (paso 34) y nombre de la base (paso 35).

---

## Parte E. Cuenta de Supabase (pasos 36 a 45) — en el Navegador

> Supabase guarda los usuarios del login cuando eliges **Supabase** en la pantalla de inicio, y las rutas de estrategias y resultados.

36. **[Navegador]** Abre https://supabase.com y da clic en **Start your project**.
37. **[Navegador]** Crea tu cuenta (con GitHub o correo) y confirma tu correo.
38. **[Navegador]** Da clic en **New project**, elige tu organización y ponle nombre (por ejemplo `balines`).
39. **[Navegador]** Escribe una contraseña para la base de datos (anótala; el proyecto no la usa, pero Supabase la pide), elige la región más cercana y da **Create new project**. Espera 1 a 2 minutos.
40. **[Navegador]** En el menú izquierdo entra a **SQL Editor** → **New query**.
41. **[Navegador]** Pega este código para crear la tabla de usuarios del proyecto:

    ```sql
    create table if not exists public.usuarios (
      id uuid primary key default gen_random_uuid(),
      nombre text not null,
      email text not null unique,
      password_hash text not null,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    ```

42. **[Navegador]** Da clic en **Run**. Debe decir *"Success. No rows returned"*.
43. **[Navegador]** Revisa en **Table Editor** que aparezca la tabla `usuarios` (vacía).
44. **[Navegador]** Entra a **Project Settings** (engrane, abajo a la izquierda) → **API** (o **Data API**) y copia el **Project URL** (ej. `https://abcdxyz.supabase.co`). **Anótalo.**
45. **[Navegador]** En **Project Settings → API Keys** copia la llave **service_role** (o **Secret key**, empieza con `sb_secret_`) con *Reveal* / copiar. **Anótala.**
    No uses la *anon / publishable*: con esa Supabase no deja crear usuarios (error de RLS).
    Esta llave es secreta: solo va en tu `.env`, nunca en el chat ni en GitHub.

**Datos que te llevas para el `.env`:** Project URL (paso 44) y llave service_role (paso 45).

---

## Parte F. Cuenta de Alpaca paper (pasos 46 a 52) — en el Navegador

> Alpaca da los precios, las cadenas de opciones y recibe las órdenes de prueba (dinero simulado).

46. **[Navegador]** Abre https://alpaca.markets y da clic en **Sign Up**.
47. **[Navegador]** Crea tu cuenta con tu correo y confírmalo.
48. **[Navegador]** Entra al dashboard. Arriba a la izquierda, en el selector de cuenta, cambia a **Paper Trading** (dinero de prueba).
49. **[Navegador]** En la página principal de Paper busca la sección **API Keys** y da clic en **Generate New Keys** (o *Regenerate*).
50. **[Navegador]** Copia la **API Key ID** (empieza con `PK`) y **anótala**.
51. **[Navegador]** Copia la **Secret Key** y **anótala en ese momento**: Alpaca solo la muestra **una vez**.
52. **[Navegador]** Revisa que tu cuenta paper tenga saldo (*Buying Power*). Si casi todo está apartado por órdenes abiertas, cancélalas o usa **Reset Account**
    (al hacer *Reset* las llaves cambian: repite los pasos 49 a 51).

**Datos que te llevas para el `.env`:** API Key ID (paso 50) y Secret Key (paso 51).

---

## Parte F2. Webull (pasos 53 a 57) — Navegador y VS Code

> **No necesitas cuenta de Webull.** Si tu `.env` no tiene llaves de Webull, el backend levanta solo un **Webull simulado**
> (precios, opciones y órdenes de prueba) para que la opción *Broker → Webull* funcione. Las llaves reales son opcionales.

53. **[VS Code · Terminal]** Entiende cómo funciona: al correr `npm run dev` (Parte H), si no hay llaves de Webull, en la terminal sale
    `Webull SIMULADO activo en http://127.0.0.1:5399`. Todo lo de ese Webull es **inventado** (precios, cadenas y órdenes en memoria que se borran al reiniciar).
54. **[VS Code · Editor]** Para usar el simulado, en el `.env` (Parte G) deja **vacías** `WEBULL_APP_KEY` y `WEBULL_APP_SECRET`
    y **no** pongas `WEBULL_SIMULADO=false` (eso lo apaga y Webull respondería 503).
55. **[Navegador]** (PWA) Para usarlo: en el login (paso 75) o en la barra de arriba elige **Broker → Webull**. La PWA avisa
    *"Webull está en modo SIMULADO"*: los precios y contratos no son reales. En **Mercado → Estrategias de** se comparan Alpaca y Webull lado a lado.
56. **[Navegador]** (Opcional, Webull real) Solo si tienes una cuenta de Webull con acceso a su **OpenAPI**: Webull la da a cuentas de EE. UU.
    (pide teléfono de EE. UU.). Si no la tienes, quédate con el simulado. En el portal de OpenAPI de Webull genera tu **App Key** y **App Secret** y anótalos.
57. **[VS Code · Editor]** (Opcional, Webull real) Pégalos en `WEBULL_APP_KEY` y `WEBULL_APP_SECRET` del `.env` (y `WEBULL_ACCOUNT_ID` si tienes varias cuentas).
    Por defecto se usa el **sandbox** de Webull (`https://api.sandbox.webull.com`); el host real no manda órdenes salvo `WEBULL_PERMITIR_REAL=true`.
    Reinicia el backend; si Webull pide aprobar el acceso en su app (2FA), apruébalo o responderá 503 hasta que lo hagas.

**Datos que te llevas para el `.env`:** nada para el simulado; App Key y App Secret solo si usas Webull real.

---

## Parte G. Crear el `.env` y pegar los datos de cada cuenta (pasos 58 a 66) — en VS Code

> El `.env` es **de cada quien**: cada integrante pone **sus** cuentas. Nunca se sube a GitHub (ya está en `.gitignore`) ni se comparte por chat.

58. **[VS Code]** (panel de archivos) En VS Code, en la raíz del proyecto (al lado de `package.json`), clic derecho → **New File** → escribe exactamente `.env` → Enter.
    Atajo: en la terminal de VS Code corre `copy .env.example .env`; así el `.env` ya trae todas las variables y solo cambias los valores (te saltas el paso 60 y sigues con 59, 61 a 66).
59. **[VS Code · Terminal]** Genera tu secreto de sesión en la terminal y copia lo que salga (una cadena larga de letras y números):

    ```powershell
    node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
    ```

60. **[VS Code · Editor]** Pega esta plantilla completa en el `.env`:

    ```env
    # ---------- Servidor ----------
    PORT=3020
    NODE_ENV=development

    # ---------- MongoDB (Parte D) ----------
    CONNECTION_STRING=PEGA_AQUI_LA_CADENA_DEL_PASO_34
    DATABASE=PEGA_AQUI_EL_NOMBRE_DEL_PASO_35

    # ---------- Supabase (Parte E) ----------
    SUPABASE_URL=PEGA_AQUI_EL_PROJECT_URL_DEL_PASO_44
    SUPABASE_KEY=PEGA_AQUI_LA_LLAVE_SERVICE_ROLE_DEL_PASO_45

    # ---------- Alpaca paper (Parte F) ----------
    ALPACA_KEY_ID=PEGA_AQUI_EL_KEY_ID_DEL_PASO_50
    ALPACA_SECRET_KEY=PEGA_AQUI_EL_SECRET_DEL_PASO_51
    ALPACA_TRADING_URL=https://paper-api.alpaca.markets
    ALPACA_DATA_URL=https://data.alpaca.markets

    # ---------- Webull (Parte F2): vacías = Webull SIMULADO ----------
    WEBULL_APP_KEY=
    WEBULL_APP_SECRET=

    # ---------- Sesión ----------
    JWT_SECRET=PEGA_AQUI_LO_QUE_SALIO_EN_EL_PASO_59
    JWT_EXPIRA=8h

    # ---------- SEC (datos financieros: Altman Z, Piotroski) ----------
    SEC_USER_AGENT=Tu Nombre tu_correo@ejemplo.com
    ```

61. **[VS Code · Editor]** Reemplaza `CONNECTION_STRING` y `DATABASE` con los datos de MongoDB (pasos 34 y 35).
62. **[VS Code · Editor]** Reemplaza `SUPABASE_URL` y `SUPABASE_KEY` con los datos de Supabase (pasos 44 y 45).
63. **[VS Code · Editor]** Reemplaza `ALPACA_KEY_ID` y `ALPACA_SECRET_KEY` con los datos de Alpaca (pasos 50 y 51).
64. **[VS Code · Editor]** Reemplaza `JWT_SECRET` con lo que salió en el paso 59.
65. **[VS Code · Editor]** Reemplaza `SEC_USER_AGENT` con tu nombre y tu correo (la SEC lo pide para dar los datos financieros gratis).
66. **[VS Code · Editor]** Revisa que no queden espacios alrededor del `=` ni comillas, y guarda con **Ctrl + S**.

| Variable | Sale de | Si falta |
| :--- | :--- | :--- |
| `CONNECTION_STRING`, `DATABASE` | Parte D | No se guardan posiciones ni funciona el login con MongoDB |
| `SUPABASE_URL`, `SUPABASE_KEY` | Parte E | El login con Supabase responde 503 |
| `ALPACA_KEY_ID`, `ALPACA_SECRET_KEY` | Parte F | No hay precios, recomendaciones ni órdenes (503) |
| `WEBULL_APP_KEY`, `WEBULL_APP_SECRET` | Parte F2 (opcional) | Se usa el Webull **simulado** (datos de prueba) |
| `JWT_SECRET` | Paso 59 | No se puede iniciar sesión ni guardar (503) |
| `SEC_USER_AGENT` | Tu nombre y correo | Fundamentales "sin datos"; lo demás funciona |

---

## Parte H. Arrancar el backend (pasos 67 a 71) — en VS Code

67. **[VS Code · Terminal]** En la terminal de VS Code, en la raíz del proyecto, corre:

    ```powershell
    npm run dev
    ```

68. **[VS Code · Terminal]** Espera a que salga en la terminal:

    ```
    API v2 (actual): http://localhost:3020/api/v2
    Database is connected to:  balines
    ```

69. **[VS Code · Terminal]** Espera ~1 minuto a que salga también `recomendaciones: listas en memoria (...)` (la primera vez calcula las recomendaciones con Alpaca).
70. **[Navegador]** Abre en el navegador **http://localhost:3020/api/v2/health** y revisa que diga `"success": true`.
71. **[VS Code · Terminal]** **Deja esta terminal abierta** todo el tiempo. Si algo sale en rojo, busca el error en la Parte L.

---

## Parte I. Arrancar la PWA (pasos 72 a 74) — en VS Code y el Navegador

72. **[VS Code · Terminal]** Abre **otra terminal** en VS Code (el botón **+** del panel de terminal). Debe estar en la misma carpeta del proyecto.
73. **[VS Code · Terminal]** Corre:

    ```powershell
    npm run pwa
    ```

74. **[Navegador]** Abre en el navegador **http://localhost:5173**. Debe aparecer la pantalla de inicio de sesión.
    El backend (paso 67) y la PWA (paso 73) deben estar corriendo **al mismo tiempo**.

---

## Parte J. Crear tu cuenta en el proyecto e iniciar sesión (pasos 75 a 81) — en el Navegador (PWA)

75. **[Navegador]** (PWA) En la pantalla de login, en **Broker**, elige **Alpaca** (o **Webull**, que sin llaves es el simulado de la Parte F2).
76. **[Navegador]** (PWA) En **Base de datos**, elige **MongoDB** o **Supabase** (la que configuraste; puedes tener cuenta en las dos).
77. **[Navegador]** (PWA) Da clic en **Crear cuenta**.
78. **[Navegador]** (PWA) Escribe tu **nombre**, tu **correo** y una **contraseña** (mínimo la que pida la pantalla) y da **Crear cuenta**.
79. **[Navegador]** (PWA) Revisa que entraste y que arriba a la derecha aparece tu nombre.
80. **[Navegador]** (PWA) Para entrar las siguientes veces: elige la **misma** base de datos del paso 76, escribe tu correo y contraseña y da **Iniciar sesión**.
81. **[VS Code · Terminal]** (Alternativa desde la terminal, con el backend detenido o en otra terminal):

    ```powershell
    # cuenta en MongoDB
    npm run crear:usuario -- --nombre="Tu Nombre" --email=tu_correo@ejemplo.com --password=MiClave123 --mongo
    # cuenta en Supabase (sin --mongo)
    npm run crear:usuario -- --nombre="Tu Nombre" --email=tu_correo@ejemplo.com --password=MiClave123
    ```

---

## Parte K. Revisar que todo funciona (pasos 82 a 87) — Navegador y VS Code

82. **[Navegador]** (PWA) En la PWA entra a **Mercado**: debe salir el mapa de empresas y el panel de **Recomendaciones** con colores (verde, amarillo, rojo).
83. **[Navegador]** (PWA) Da clic en una estrategia del panel (por ejemplo **The Wheel**) y revisa que salgan empresas con su semáforo.
84. **[Navegador]** (PWA) Entra a **Screener**, escribe un ticker (por ejemplo `NVDA`) y revisa que salgan las velas, la proyección y las 4 estrategias.
85. **[Navegador]** (PWA) Baja en el Screener hasta **Mejor entrada en los próximos 15 días** y revisa que salga la tabla de día y strike.
86. **[VS Code · Terminal]** En otra terminal corre las pruebas del backend y revisa que todo diga `pass` y nada `fail`:

    ```powershell
    npm run test:unit
    ```

87. **[VS Code · Terminal]** Corre las pruebas de la PWA y revisa lo mismo:

    ```powershell
    npm run pwa:test
    ```

---

## Parte L. Si algo falla

| Error que ves | Qué significa | Cómo se arregla |
| :--- | :--- | :--- |
| `nodemon no se reconoce...` / `Cannot find module` | No se instalaron las dependencias | Parte C (pasos 19 a 23) |
| `Repository not found` al clonar | No tienes acceso al repositorio | Paso 11 |
| `querySrv ECONNREFUSED` / `ENOTFOUND` / `EBADRESP` | Tu red no resuelve el DNS de MongoDB Atlas | Cambia el DNS de Windows a `8.8.8.8` y `1.1.1.1`, corre `ipconfig /flushdns` y reinicia `npm run dev`. O en Atlas usa la cadena **sin** `+srv` |
| `bad auth : Authentication failed` | Usuario o contraseña de MongoDB mal | Pasos 28, 29 y 34 |
| MongoDB no conecta pero sí hay internet | Tu IP no está permitida en Atlas | Paso 31 |
| `Supabase no deja crear usuarios ... (RLS)` | Pusiste la llave *anon* | Paso 45: usa la *service_role / secret* |
| `relation "public.usuarios" does not exist` | Falta la tabla en Supabase | Pasos 40 a 42 |
| `Alpaca: HTTP 401` / `unauthorized` | Llaves de Alpaca malas o de otra cuenta | Pasos 49 a 51 y 63; reinicia el backend |
| `503` al iniciar sesión o guardar | Falta `JWT_SECRET` o no configuraste la base elegida | Pasos 59 y 64, o Parte D / E |
| `Ya existe una cuenta con ese correo` | Ese correo ya está registrado en esa base | Usa **Iniciar sesión** (paso 80) |
| `EADDRINUSE: 3020` | Ya hay otro backend corriendo | Cierra la otra terminal, o `netstat -ano \| findstr :3020` y `taskkill /PID <número> /F` |
| PWA: *"No hay conexión con la API"* | El backend no está corriendo | Parte H en otra terminal |
| Vite: `Failed to resolve import` / `EBUSY` | Dependencias de la PWA incompletas | Cierra `npm run pwa`, repite el paso 21 y vuelve a abrirla |
| Recomendaciones vacías | Mercado cerrado (spreads anchos) o llaves de Alpaca mal | Revisa la consola del backend; con el mercado abierto salen más |
| Webull: `503 ... no está configurado` | Pusiste `WEBULL_SIMULADO=false` sin llaves | Quita esa línea del `.env` y reinicia el backend (pasos 53 y 54) |
| Webull: `503` pidiendo aprobación | Webull real pide aprobar el acceso (2FA) | Apruébalo en la app de Webull (paso 57) |
| Fundamentales "sin datos" | Falta `SEC_USER_AGENT` | Paso 65 |

---

## Parte M. Cada vez que vuelvas a trabajar (resumen) — VS Code y Navegador

1. **[VS Code · Terminal]** `git pull origin main` (bajar lo nuevo del equipo).
2. **[VS Code · Terminal]** `npm install` y `npm run pwa:instalar` (por si agregaron dependencias).
3. **[VS Code · Terminal]** Terminal 1: `npm run dev`.
4. **[VS Code · Terminal]** Terminal 2: `npm run pwa`.
5. **[Navegador]** Navegador: **http://localhost:5173** → iniciar sesión.

> Tu `.env` no cambia con `git pull` (no está en el repositorio).

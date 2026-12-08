# Backend — Sistema DVUS

API REST en **Node.js + Express + MongoDB (Mongoose)**. Autenticación con **bcrypt** (contraseñas) y **JWT** (sesión de 8 h).

## Puesta en marcha

1. Instalar dependencias:

   ```bash
   cd backend
   npm install
   ```

2. Crear el archivo `.env` a partir de `.env.example` y completar:
   - `MONGODB_URI`: cadena de conexión de MongoDB Atlas (Atlas → Database → Connect → Drivers).
     En Atlas, agregue su IP en **Network Access**.
   - `MONGODB_DB`: nombre de la base (por defecto `dvus`; se crea sola).
   - `JWT_SECRET`: texto aleatorio largo. Para generarlo:
     `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`
   - `CORS_ORIGINS`: dirección donde se abre el frontend (Live Server: `http://127.0.0.1:5500`).

   El `.env` tiene secretos: **no se sube a GitHub** (está en `.gitignore`).

3. Cargar los datos iniciales (4 formularios, 20 preguntas del Anexo y cuentas de prueba):

   ```bash
   npm run seed          # solo si la base está vacía
   npm run seed:reset    # BORRA los datos del sistema y vuelve a sembrar
   ```

   | Cuenta | Correo | Contraseña |
   |---|---|---|
   | Administrador | `admin.dvus@unah.edu.hn` | `Admin2026` |
   | Docente demo | `carlos.mendez@unah.edu.hn` | `Docente2026` |

4. Levantar la API:

   ```bash
   npm run dev     # con nodemon (se reinicia al guardar)
   npm start       # sin nodemon
   ```

   Comprobar: <http://localhost:3000/api/salud>

5. Abrir `frontend/index.html` con **Live Server**. El frontend llama a la API en
   `http://localhost:3000/api` (`CONFIG.API_URL` en `frontend/js/controlador.js`).

## Estructura

```text
backend/
├── index.js            # arranque: conecta a MongoDB y levanta el servidor
├── app.js              # Express: helmet, CORS, JSON, rutas /api y errores
├── config/             # variables de entorno, conexión y reglas (5–10 preguntas, intentos)
├── models/             # Usuario, Formulario, Pregunta, Cuestionario, BorradorFormulario
├── routes/             # endpoints agrupados por recurso
├── controllers/        # lógica de cada endpoint
├── services/           # decisión (puntajes), reglas del banco, autenticación
├── middlewares/        # JWT y roles, límites de peticiones, manejo de errores
├── utils/              # ApiError y validaciones
└── scripts/            # seed.js y datos-semilla.js
```

## Endpoints

Rutas protegidas: encabezado `Authorization: Bearer <token>`. Errores: `{ codigo, mensaje, ... }`.

**Un solo inicio de sesión:** docentes y administradores usan el mismo login; el servidor autentica con correo
y contraseña y el `rol` guardado en la cuenta decide el panel. Las rutas *admin* no revelan que existen: sin
sesión responden `401 SESION` y con sesión de otro rol `404 NO_EXISTE` (`La ruta … no existe.`), exactamente
igual que cualquier ruta inventada dentro de `/api`.

| Método | Ruta | Acceso | Descripción |
|---|---|---|---|
| POST | `/api/auth/login` | público | `{ correo, contrasena }` → `{ token, usuario }` (el rol viene de la cuenta; 3 intentos → bloqueo progresivo de 2, 5 y 15 min) |
| POST | `/api/auth/registro` | público | Crea una cuenta docente (correo `@unah.edu.hn`) |
| GET | `/api/auth/yo` | sesión | Usuario de la sesión |
| GET | `/api/formularios[?incluirEliminados=1]` | público | Catálogo |
| POST | `/api/formularios` | admin | Crea formulario + 5 a 10 preguntas |
| PATCH | `/api/formularios/:codigo` | admin | Nombre y descripción |
| POST | `/api/formularios/:codigo/desactivar` | admin | Desactiva el formulario y sus preguntas |
| POST | `/api/formularios/:codigo/reactivar` | admin | `{ ids }` reactiva formulario y preguntas (máx. 10) |
| DELETE | `/api/formularios/:codigo` | admin | Eliminación lógica + borra sus preguntas |
| GET | `/api/formularios/siguiente-codigo` | admin | Próximo código libre |
| GET/PUT/DELETE | `/api/formularios/borrador` | admin | Borrador del asistente (uno a la vez) |
| GET | `/api/preguntas[?activas=1]` | sesión | Banco (el docente solo recibe las activas) |
| GET | `/api/preguntas/siguiente-codigo`, `/api/preguntas/:id` | admin | |
| POST/PUT/DELETE | `/api/preguntas[/:id]` | admin | Valida 5–10 preguntas activas por formulario |
| GET | `/api/cuestionarios` | docente | Mis cuestionarios |
| GET | `/api/cuestionarios/:id` | dueño/admin | |
| PUT | `/api/cuestionarios/:id` | docente | Autoguardado / finalizar (el servidor recalcula el resultado) |
| DELETE | `/api/cuestionarios/:id` | docente | Eliminación lógica de uno sin finalizar |
| GET | `/api/admin/cuestionarios` | admin | Todos (incluye descartados) |
| GET | `/api/usuarios` | admin | Usuarios |
| PATCH | `/api/usuarios/:id` | admin | `{ activo }` (solo docentes; los administradores se habilitan o deshabilitan en la base) o desbloquear (cualquier cuenta) |
| GET | `/api/salud` | público | Estado de la API y la base |

/* =====================================================================
   Autenticación: bcrypt para contraseñas y JWT para la sesión.

   Un solo inicio de sesión para todos: se autentica con correo y
   contraseña, y el rol guardado en la cuenta decide a qué panel entra
   (la autorización la hace cada ruta con soloAdmin / soloDocente).

   Sin enumeración de cuentas: correo inexistente y contraseña incorrecta
   responden IGUAL, cuentan como intento fallido y bloquean igual.

   Bloqueo progresivo por correo: 3 fallos → 2 min; si vuelve a bloquearse
   antes de 1 h → 5 min; después → 15 min (tope). Vuelve a 2 min con un
   login correcto, al desbloquear el administrador o tras 1 h sin bloqueos.
   Los fallos sueltos se olvidan tras 10 min sin fallar.
   - Cuentas existentes: el registro vive en el propio usuario (intentos_fallidos,
     bloqueado_hasta, ultimo_fallo, bloqueos_consecutivos, ultimo_bloqueo),
     así el administrador puede desbloquearlas.
   - Correos no registrados: el mismo registro en memoria por correo (se pierde
     al reiniciar el servidor; en producción con varias instancias: Redis).
   Las dos variantes siguen exactamente las mismas reglas (registrarFallo).
   ===================================================================== */
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const { MAX_INTENTOS, BLOQUEOS_MS, VENTANA_INTENTOS_MS, REINICIO_BLOQUEOS_MS } = require('../config/constantes');
const Usuario = require('../models/Usuario');
const ApiError = require('../utils/ApiError');

const MSJ_CREDENCIALES = 'Credenciales incorrectas. Verifique su correo y su contraseña.';

/** Error de bloqueo con los minutos que faltan (2, 5 o 15 al bloquear; menos si ya va corriendo). */
function errorBloqueo(hasta) {
    const min = Math.max(1, Math.ceil((new Date(hasta) - Date.now()) / 60000));
    return new ApiError(429, 'BLOQUEADO', `Demasiados intentos, debe esperar ${min} ${min === 1 ? 'minuto' : 'minutos'} para volver a intentar.`,
        { hasta: new Date(hasta).toISOString() });
}

const haceMasDe = (fecha, ms, ahora) => !fecha || ahora - new Date(fecha) > ms;

/** Olvida lo vencido: bloqueo que ya terminó y fallos sueltos de hace más de 10 min. */
function normalizar(reg, ahora) {
    if (reg.bloqueado_hasta && new Date(reg.bloqueado_hasta) <= ahora) {
        reg.bloqueado_hasta = null;
        reg.intentos_fallidos = 0;
    }
    if (!reg.bloqueado_hasta && haceMasDe(reg.ultimo_fallo, VENTANA_INTENTOS_MS, ahora)) reg.intentos_fallidos = 0;
}

/** Suma un fallo; al llegar a 3 bloquea con el escalón que corresponde. Devuelve la fecha de fin o null. */
function registrarFallo(reg, ahora) {
    reg.intentos_fallidos = (reg.intentos_fallidos || 0) + 1;
    reg.ultimo_fallo = ahora;
    if (reg.intentos_fallidos < MAX_INTENTOS) return null;

    if (haceMasDe(reg.ultimo_bloqueo, REINICIO_BLOQUEOS_MS, ahora)) reg.bloqueos_consecutivos = 0;
    const escalon = Math.min(reg.bloqueos_consecutivos || 0, BLOQUEOS_MS.length - 1);
    reg.bloqueos_consecutivos = (reg.bloqueos_consecutivos || 0) + 1;
    reg.ultimo_bloqueo = ahora;
    reg.bloqueado_hasta = new Date(ahora.getTime() + BLOQUEOS_MS[escalon]);
    return reg.bloqueado_hasta;
}

// Hash ficticio para comparar aunque el correo no exista (mismo tiempo de respuesta)
const HASH_FICTICIO = bcrypt.hashSync('contraseña-que-no-existe', env.BCRYPT_RONDAS);

const anonimos = new Map(); // correo → { intentos_fallidos, bloqueado_hasta, ultimo_fallo, bloqueos_consecutivos, ultimo_bloqueo }

/* Limpieza periódica para que el mapa no crezca sin límite. Solo se borra una entrada cuando ya
   equivale a una nueva (sin bloqueo, fallos olvidados y escalón reiniciado): así borrarla no cambia
   nada visible y un correo inexistente se comporta igual que uno registrado. */
const LIMPIEZA_MS = 10 * 60 * 1000;
setInterval(() => {
    const ahora = new Date();
    for (const [correo, reg] of anonimos) {
        normalizar(reg, ahora);
        if (!reg.bloqueado_hasta && !reg.intentos_fallidos && haceMasDe(reg.ultimo_bloqueo, REINICIO_BLOQUEOS_MS, ahora)) {
            anonimos.delete(correo);
        }
    }
}, LIMPIEZA_MS).unref();

const hashContrasena = (texto) => bcrypt.hash(texto, env.BCRYPT_RONDAS);

function firmarToken(usuario) {
    return jwt.sign({ rol: usuario.rol }, env.JWT_SECRET, { subject: String(usuario._id), expiresIn: env.JWT_EXPIRA });
}

function verificarToken(token) {
    return jwt.verify(token, env.JWT_SECRET);
}

async function login(correo, contrasena) {
    const correoN = String(correo || '').trim().toLowerCase();
    const u = await Usuario.findOne({ correo_institucional: correoN }).select('+contraseña_hash');

    // Registro de intentos: el del usuario si existe; si no, uno anónimo por correo
    let reg = u;
    if (!reg) {
        reg = anonimos.get(correoN) || { intentos_fallidos: 0, bloqueado_hasta: null, ultimo_fallo: null, bloqueos_consecutivos: 0, ultimo_bloqueo: null };
        anonimos.set(correoN, reg);
    }

    const ahora = new Date();
    if (reg.bloqueado_hasta && new Date(reg.bloqueado_hasta) > ahora) throw errorBloqueo(reg.bloqueado_hasta);
    normalizar(reg, ahora);

    const coincide = await bcrypt.compare(String(contrasena || ''), u ? u['contraseña_hash'] : HASH_FICTICIO);
    const valido = !!u && coincide;

    if (!valido) {
        const bloqueo = registrarFallo(reg, ahora);
        if (u) await u.save();
        if (bloqueo) throw errorBloqueo(bloqueo);
        throw new ApiError(401, 'CREDENCIALES', MSJ_CREDENCIALES, { restantes: MAX_INTENTOS - reg.intentos_fallidos });
    }

    // Solo quien ya demostró tener la contraseña correcta ve este aviso
    if (!u.activo) throw new ApiError(403, 'INACTIVO', 'Su cuenta está deshabilitada. Contacte al administrador de la DVUS.');

    // Login correcto: se reinicia todo, incluido el escalón del bloqueo progresivo
    Object.assign(u, { intentos_fallidos: 0, bloqueado_hasta: null, ultimo_fallo: null, bloqueos_consecutivos: 0, ultimo_bloqueo: null });
    await u.save();
    return { token: firmarToken(u), usuario: u.toJSON() };
}

module.exports = { login, hashContrasena, firmarToken, verificarToken };

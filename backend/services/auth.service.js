/* =====================================================================
   Autenticación: bcrypt para contraseñas y JWT para la sesión.

   Inicio de sesión sin enumeración de cuentas: correo inexistente,
   contraseña incorrecta y cuenta de otro rol responden IGUAL, cuentan
   como intento fallido y bloquean igual (3 intentos → 2 minutos).
   - Cuentas existentes: intentos en el propio usuario (intentos_fallidos,
     bloqueado_hasta), así el administrador puede desbloquearlas.
   - Correos no registrados: limitador en memoria por correo (se reinicia
     al reiniciar el servidor; en producción con varias instancias: Redis).
   ===================================================================== */
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const { MAX_INTENTOS, BLOQUEO_MS } = require('../config/constantes');
const Usuario = require('../models/Usuario');
const ApiError = require('../utils/ApiError');

const MSJ_CREDENCIALES = 'Credenciales incorrectas. Verifique su correo, su contraseña y el tipo de acceso seleccionado.';
const MSJ_BLOQUEO = 'Demasiados intentos, debe esperar 2 minutos para volver a intentar.';

// Hash ficticio para comparar aunque el correo no exista (mismo tiempo de respuesta)
const HASH_FICTICIO = bcrypt.hashSync('contraseña-que-no-existe', env.BCRYPT_RONDAS);

const anonimos = new Map(); // correo → { intentos_fallidos, bloqueado_hasta, ultimo }

// Limpieza periódica para que el mapa no crezca sin límite (entradas sin bloqueo vigente y viejas)
const LIMPIEZA_MS = 10 * 60 * 1000;
setInterval(() => {
    const ahora = Date.now();
    for (const [correo, reg] of anonimos) {
        const bloqueado = reg.bloqueado_hasta && new Date(reg.bloqueado_hasta) > ahora;
        if (!bloqueado && ahora - reg.ultimo > LIMPIEZA_MS) anonimos.delete(correo);
    }
}, LIMPIEZA_MS).unref();

const hashContrasena = (texto) => bcrypt.hash(texto, env.BCRYPT_RONDAS);

function firmarToken(usuario) {
    return jwt.sign({ rol: usuario.rol }, env.JWT_SECRET, { subject: String(usuario._id), expiresIn: env.JWT_EXPIRA });
}

function verificarToken(token) {
    return jwt.verify(token, env.JWT_SECRET);
}

async function login(correo, contrasena, rolEsperado) {
    const correoN = String(correo || '').trim().toLowerCase();
    const u = await Usuario.findOne({ correo_institucional: correoN }).select('+contraseña_hash');

    // Registro de intentos: el del usuario si existe; si no, uno anónimo por correo
    let reg = u;
    if (!reg) {
        reg = anonimos.get(correoN) || { intentos_fallidos: 0, bloqueado_hasta: null };
        reg.ultimo = Date.now();
        anonimos.set(correoN, reg);
    }

    if (reg.bloqueado_hasta && new Date(reg.bloqueado_hasta) > new Date()) {
        throw new ApiError(429, 'BLOQUEADO', MSJ_BLOQUEO, { hasta: new Date(reg.bloqueado_hasta).toISOString() });
    }
    if (reg.bloqueado_hasta) { // el bloqueo ya venció
        reg.intentos_fallidos = 0;
        reg.bloqueado_hasta = null;
    }

    const coincide = await bcrypt.compare(String(contrasena || ''), u ? u['contraseña_hash'] : HASH_FICTICIO);
    const valido = !!u && coincide && (!rolEsperado || u.rol === rolEsperado);

    if (!valido) {
        reg.intentos_fallidos += 1;
        let bloqueo = null;
        if (reg.intentos_fallidos >= MAX_INTENTOS) {
            reg.bloqueado_hasta = new Date(Date.now() + BLOQUEO_MS);
            bloqueo = reg.bloqueado_hasta.toISOString();
        }
        if (u) await u.save();
        if (bloqueo) throw new ApiError(429, 'BLOQUEADO', MSJ_BLOQUEO, { hasta: bloqueo });
        throw new ApiError(401, 'CREDENCIALES', MSJ_CREDENCIALES, { restantes: MAX_INTENTOS - reg.intentos_fallidos });
    }

    // Solo quien ya demostró tener la contraseña y el rol correctos ve este aviso
    if (!u.activo) throw new ApiError(403, 'INACTIVO', 'Su cuenta está deshabilitada. Contacte al administrador de la DVUS.');

    u.intentos_fallidos = 0;
    u.bloqueado_hasta = null;
    await u.save();
    return { token: firmarToken(u), usuario: u.toJSON() };
}

module.exports = { login, hashContrasena, firmarToken, verificarToken };

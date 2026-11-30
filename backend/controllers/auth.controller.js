const Usuario = require('../models/Usuario');
const ApiError = require('../utils/ApiError');
const { texto } = require('../utils/validar');
const { DOMINIO, ROLES } = require('../config/constantes');
const authService = require('../services/auth.service');

/** POST /api/auth/login  { correo, contrasena, rol } → { token, usuario } */
async function login(req, res) {
    const { correo, contrasena, rol } = req.body || {};
    if (!texto(correo) || !contrasena) throw ApiError.solicitud('Ingrese su correo institucional y su contraseña.');
    const rolEsperado = ROLES.includes(rol) ? rol : null;
    const resultado = await authService.login(correo, contrasena, rolEsperado);
    res.json(resultado);
}

/** POST /api/auth/registro  { nombre, correo, contrasena } → usuario (siempre rol docente) */
async function registro(req, res) {
    const nombre = texto(req.body?.nombre);
    const correo = texto(req.body?.correo).toLowerCase();
    const contrasena = String(req.body?.contrasena || '');

    if (nombre.length < 3) throw ApiError.solicitud('Ingrese su nombre completo.');
    if (!/^[^\s@]+@[^\s@]+$/.test(correo) || !correo.endsWith(DOMINIO)) {
        throw ApiError.solicitud(`El correo debe ser institucional (${DOMINIO}). Verifique e intente de nuevo.`);
    }
    if (contrasena.length < 8) throw ApiError.solicitud('La contraseña debe tener al menos 8 caracteres.');
    if (contrasena.length > 72) throw ApiError.solicitud('La contraseña no puede tener más de 72 caracteres.'); // límite de bcrypt

    if (await Usuario.exists({ correo_institucional: correo })) {
        // Pendiente (ver CLAUDE.md, Seguridad): respuesta genérica + correo de confirmación
        throw ApiError.conflicto('Ya existe una cuenta con este correo institucional. Inicie sesión o use otro correo.', 'DUPLICADO');
    }

    const usuario = await Usuario.create({
        correo_institucional: correo,
        nombre,
        rol: 'docente', // el registro público nunca crea administradores
        'contraseña_hash': await authService.hashContrasena(contrasena)
    });
    res.status(201).json(usuario.toJSON());
}

/** GET /api/auth/yo → usuario de la sesión actual */
async function yo(req, res) {
    res.json(req.usuario.toJSON());
}

module.exports = { login, registro, yo };

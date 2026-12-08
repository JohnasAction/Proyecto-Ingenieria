const Usuario = require('../models/Usuario');
const ApiError = require('../utils/ApiError');
const { idValido } = require('../utils/validar');

/** GET /api/usuarios (admin) */
async function listar(_req, res) {
    const usuarios = await Usuario.find().sort({ fecha_registro: 1 });
    res.json(usuarios);
}

/**
 * PATCH /api/usuarios/:id (admin)
 * Solo permite: { activo } para habilitar/deshabilitar docentes (no administradores), o
 * { intentos_fallidos: 0, bloqueado_hasta: null } para desbloquear (cualquier cuenta).
 */
async function actualizar(req, res) {
    const id = idValido(req.params.id, 'El usuario no existe.');
    const u = await Usuario.findById(id);
    if (!u) throw ApiError.noExiste('El usuario no existe.');
    const cambios = req.body || {};

    if ('activo' in cambios) {
        if (typeof cambios.activo !== 'boolean') throw ApiError.solicitud('El estado debe ser verdadero o falso.');
        // Las cuentas de administrador (incluida la propia) solo se habilitan o deshabilitan
        // desde la base de datos, igual que se crean. Desbloquearlas sí se permite.
        if (u.rol === 'administrador') {
            throw ApiError.prohibido('Las cuentas de administrador solo se habilitan o deshabilitan desde la base de datos.');
        }
        u.activo = cambios.activo;
    }
    if ('intentos_fallidos' in cambios || 'bloqueado_hasta' in cambios) {
        // Desbloquear: los únicos valores aceptados son los de reinicio (también vuelve al primer escalón)
        Object.assign(u, { intentos_fallidos: 0, bloqueado_hasta: null, ultimo_fallo: null, bloqueos_consecutivos: 0, ultimo_bloqueo: null });
    }
    await u.save();
    res.json(u);
}

module.exports = { listar, actualizar };

/* Respuestas de error uniformes: { codigo, mensaje, ...extra }.
   Express 5 envía aquí también los errores de los controladores async. */
const mongoose = require('mongoose');
const ApiError = require('../utils/ApiError');
const env = require('../config/env');
const { autenticar } = require('./auth');

/* Ruta inexistente. Dentro de /api se exige sesión antes de responder 404, igual que en las
   rutas protegidas: así una ruta de administrador y una inventada responden lo mismo
   (sin sesión → 401 SESION; con sesión de docente → 404 con el mismo mensaje). */
async function rutaNoEncontrada(req, res) {
    if (req.originalUrl.startsWith('/api/')) await autenticar(req, res, () => {});
    throw ApiError.rutaInexistente(req);
}

// eslint-disable-next-line no-unused-vars
function manejadorErrores(err, _req, res, _next) {
    if (err instanceof ApiError) {
        return res.status(err.estado).json({ codigo: err.codigo, mensaje: err.message, ...err.extra });
    }
    if (err instanceof mongoose.Error.ValidationError) {
        const primero = Object.values(err.errors)[0];
        return res.status(400).json({ codigo: 'VALIDACION', mensaje: primero?.message || 'Datos inválidos.' });
    }
    if (err instanceof mongoose.Error.CastError) {
        return res.status(404).json({ codigo: 'NO_EXISTE', mensaje: 'El recurso no existe.' });
    }
    if (err?.code === 11000) {
        return res.status(409).json({ codigo: 'DUPLICADO', mensaje: 'Ya existe un registro con esos datos.' });
    }
    if (err?.type === 'entity.parse.failed') {
        return res.status(400).json({ codigo: 'VALIDACION', mensaje: 'El cuerpo de la petición no es un JSON válido.' });
    }
    if (err?.type === 'entity.too.large') {
        return res.status(413).json({ codigo: 'VALIDACION', mensaje: 'La petición es demasiado grande.' });
    }
    if (err?.message?.startsWith('CORS')) {
        return res.status(403).json({ codigo: 'CORS', mensaje: err.message });
    }

    console.error('[DVUS] Error no controlado:', err);
    return res.status(500).json({
        codigo: 'ERROR_SERVIDOR',
        mensaje: 'Ocurrió un error en el servidor. Intente de nuevo.',
        ...(env.PRODUCCION ? {} : { detalle: err?.message })
    });
}

module.exports = { rutaNoEncontrada, manejadorErrores };

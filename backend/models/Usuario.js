const { Schema, model } = require('mongoose');
const { ROLES, DOMINIO } = require('../config/constantes');

/* Colección USUARIOS del documento de análisis. */
const usuarioSchema = new Schema({
    correo_institucional: {
        type: String,
        required: true,
        unique: true,
        lowercase: true,
        trim: true,
        validate: { validator: (v) => v.endsWith(DOMINIO), message: `El correo debe terminar en ${DOMINIO}.` }
    },
    nombre: { type: String, required: true, trim: true, maxlength: 120 },
    rol: { type: String, enum: ROLES, required: true, default: 'docente' },
    // bcrypt; nunca se devuelve al cliente (select: false + toJSON)
    'contraseña_hash': { type: String, required: true, select: false },
    // Bloqueo de inicio de sesión (ver services/auth.service.js)
    intentos_fallidos: { type: Number, default: 0 },
    bloqueado_hasta: { type: Date, default: null },
    ultimo_fallo: { type: Date, default: null },
    bloqueos_consecutivos: { type: Number, default: 0 }, // escalón del bloqueo progresivo
    ultimo_bloqueo: { type: Date, default: null },
    activo: { type: Boolean, default: true },
    fecha_registro: { type: Date, default: Date.now }
}, {
    collection: 'usuarios',
    versionKey: false,
    toJSON: {
        transform(_doc, ret) {
            delete ret['contraseña_hash'];
            return ret;
        }
    }
});

module.exports = model('Usuario', usuarioSchema);

/* Validaciones pequeñas reutilizadas por los controladores. */
const mongoose = require('mongoose');
const ApiError = require('./ApiError');
const { RESPUESTAS } = require('../config/constantes');

const texto = (v) => (typeof v === 'string' ? v.trim() : '');

/** Normaliza espacios del texto de una pregunta. */
const textoPregunta = (v) => texto(v).replace(/\s+/g, ' ');

/** Comparación de textos sin mayúsculas, acentos ni espacios extra (para detectar duplicados). */
const normalizar = (v) => textoPregunta(v).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/** "si" / "sí" → "sí"; cualquier otro valor válido → "no". Devuelve null si no es sí/no. */
function respuesta(v) {
    const t = texto(v).toLowerCase();
    if (t === 'si' || t === 'sí') return 'sí';
    if (t === 'no') return 'no';
    return null;
}

function idValido(id, mensaje = 'El recurso no existe.') {
    if (!mongoose.isValidObjectId(id) || !/^[a-f0-9]{24}$/i.test(String(id))) throw ApiError.noExiste(mensaje);
    return String(id);
}

/** Valida el texto de una pregunta (mismas reglas que el frontend). */
function validarTextoPregunta(valor) {
    const t = textoPregunta(valor);
    if (t.length < 10) throw ApiError.solicitud('La pregunta es demasiado corta. Escríbala completa para que el docente la entienda.');
    if (t.length > 300) throw ApiError.solicitud('La pregunta no puede tener más de 300 caracteres.');
    if (!t.endsWith('?')) throw ApiError.solicitud('La pregunta debe terminar con el signo "?".');
    return t;
}

module.exports = { texto, textoPregunta, normalizar, respuesta, idValido, validarTextoPregunta, RESPUESTAS };

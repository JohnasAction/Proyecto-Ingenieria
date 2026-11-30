/* Reglas de negocio compartidas (mismos valores que CONFIG en frontend/js/controlador.js). */
module.exports = {
    MIN_PREGUNTAS_FORMULARIO: 5,   // cada formulario activo: mínimo 5 preguntas activas …
    MAX_PREGUNTAS_FORMULARIO: 10,  // … y máximo 10 (cada una vale 100 % / n)
    MAX_INTENTOS: 3,               // 3 intentos fallidos de inicio de sesión …
    BLOQUEO_MS: 2 * 60 * 1000,     // … bloquean la cuenta 2 minutos
    DOMINIO: '@unah.edu.hn',
    ROLES: ['docente', 'administrador'],
    RESPUESTAS: ['sí', 'no']
};

/* Reglas de negocio compartidas (mismos valores que CONFIG en frontend/js/controlador.js). */
module.exports = {
    MIN_PREGUNTAS_FORMULARIO: 5,   // cada formulario activo: mínimo 5 preguntas activas …
    MAX_PREGUNTAS_FORMULARIO: 10,  // … y máximo 10 (cada una vale 100 % / n)
    MAX_INTENTOS: 3,               // 3 intentos fallidos de inicio de sesión …
    // … bloquean el correo con bloqueo progresivo: 2, 5 y 15 minutos (15 es el tope)
    BLOQUEOS_MS: [2, 5, 15].map((min) => min * 60 * 1000),
    VENTANA_INTENTOS_MS: 10 * 60 * 1000,  // fallos sueltos se olvidan tras 10 min sin fallar
    REINICIO_BLOQUEOS_MS: 60 * 60 * 1000, // 1 h sin bloqueos nuevos → vuelve al primer escalón
    DOMINIO: '@unah.edu.hn',
    ROLES: ['docente', 'administrador'],
    RESPUESTAS: ['sí', 'no']
};

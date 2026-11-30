/* =====================================================================
   Reglas del banco de preguntas (mismas que Reglas del frontend; aquí se
   revalidan porque el cliente no es confiable):
   - Cada formulario activo debe tener entre MIN (5) y MAX (10) preguntas activas.
   - Solo se bloquea lo que EMPEORA: pasar de 10, bajar de 5 o asignar
     preguntas activas a un formulario inactivo.
   ===================================================================== */
const { MIN_PREGUNTAS_FORMULARIO: MIN, MAX_PREGUNTAS_FORMULARIO: MAX } = require('../config/constantes');
const ApiError = require('../utils/ApiError');

/** Preguntas activas por formulario: { "001": 5, ... } */
function conteo(preguntas) {
    const n = {};
    preguntas.forEach((p) => {
        if (p.activo && p.formulario_apoyado) n[p.formulario_apoyado] = (n[p.formulario_apoyado] || 0) + 1;
    });
    return n;
}

/** Devuelve el mensaje de error del cambio antes → después, o null si es válido. */
function validarCambio(antes, despues, formularios) {
    if (despues.some((p) => p.activo && !p.formulario_apoyado)) {
        return 'Elija el formulario que apoya la pregunta.';
    }
    const a = conteo(antes);
    const d = conteo(despues);
    const codigos = new Set([...Object.keys(a), ...Object.keys(d)]);
    for (const c of codigos) {
        const na = a[c] || 0;
        const nd = d[c] || 0;
        if (na === nd) continue;
        const f = formularios.find((x) => x.codigo === c && !x.eliminado);
        if (nd > na && !f) return `El formulario F-${c} no existe.`;
        if (nd > na && f && !f.activo) {
            return `El formulario F-${c} está inactivo. Actívelo antes de asignarle preguntas activas.`;
        }
        if (!f || !f.activo) continue;
        if (nd > MAX && nd > na) {
            return `F-${c} llegaría a ${nd} preguntas activas y el máximo por formulario es ${MAX}. Desactive o mueva otra pregunta de F-${c} primero.`;
        }
        if (nd < MIN && nd < na) {
            return `F-${c} quedaría con ${nd} preguntas activas y el mínimo por formulario es ${MIN}. Agregue o active otra pregunta para F-${c} primero.`;
        }
    }
    return null;
}

/** Igual que validarCambio, pero lanza ApiError 409 (código RANGO, como en el frontend). */
function exigirCambioValido(antes, despues, formularios) {
    const error = validarCambio(antes, despues, formularios);
    if (error) throw ApiError.conflicto(error, 'RANGO');
}

module.exports = { conteo, validarCambio, exigirCambioValido };

/* =====================================================================
   Lógica de decisión (misma que Decision.calcular del frontend).
   - Cada pregunta apoya a UN formulario cuando el docente da UNA respuesta.
   - Cada formulario se mide sobre 100 %: cada pregunta que lo apoya vale
     100 % / n, donde n = sus preguntas activas (5 → 20 %, 10 → 10 %).
   - Se recomienda el de mayor porcentaje; si varios empatan, se guardan
     separados por coma; si ninguno suma, formulario_recomendado = null.
   El servidor SIEMPRE recalcula: no confía en los puntajes que envía el cliente.
   ===================================================================== */
const redondear = (n) => Math.round(n * 10) / 10;

const clave = (respuesta) => (respuesta === 'sí' || respuesta === 'si' ? 'si' : 'no');

/**
 * @param {Array<{pregunta_codigo, respuesta}>} respuestas
 * @param {Array} preguntas    preguntas del banco (se cuentan solo las activas)
 * @param {Array} formularios  formularios vigentes (se usan solo los activos)
 */
function calcular(respuestas, preguntas, formularios) {
    const codigos = formularios.filter((f) => f.activo !== false && !f.eliminado).map((f) => f.codigo);
    const puntaje_acumulado = {};
    const total = {};
    codigos.forEach((c) => { puntaje_acumulado[c] = 0; total[c] = 0; });

    preguntas.forEach((p) => {
        if (p.activo !== false && p.formulario_apoyado in total) total[p.formulario_apoyado]++;
    });

    const porCodigo = new Map(preguntas.map((p) => [p.codigo, p]));
    respuestas.forEach((r) => {
        const p = porCodigo.get(r.pregunta_codigo);
        if (!p || p.activo === false || !(p.formulario_apoyado in puntaje_acumulado)) return;
        if (clave(r.respuesta) === clave(p.respuesta_apoyo)) puntaje_acumulado[p.formulario_apoyado]++;
    });

    const porcentaje_por_formulario = {};
    codigos.forEach((c) => {
        porcentaje_por_formulario[c] = total[c] > 0 ? redondear((puntaje_acumulado[c] / total[c]) * 100) : 0;
    });

    const mejor = Math.max(0, ...Object.values(porcentaje_por_formulario));
    const empatados = mejor > 0 ? codigos.filter((c) => porcentaje_por_formulario[c] === mejor) : [];

    return {
        puntaje_acumulado,
        porcentaje_por_formulario,
        formulario_recomendado: empatados.length ? empatados.join(',') : null
    };
}

module.exports = { calcular, clave, redondear };

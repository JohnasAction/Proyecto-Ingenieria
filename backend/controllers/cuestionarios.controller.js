const Cuestionario = require('../models/Cuestionario');
const Pregunta = require('../models/Pregunta');
const Formulario = require('../models/Formulario');
const ApiError = require('../utils/ApiError');
const { texto, respuesta, idValido } = require('../utils/validar');
const { calcular } = require('../services/decision.service');

const MAS_RECIENTES = { fecha_respuesta: -1 };
const esDueno = (c, usuario) => String(c.usuario_id) === String(usuario._id);

/** GET /api/cuestionarios (docente) — los propios, sin los eliminados. */
async function misCuestionarios(req, res) {
    res.json(await Cuestionario.find({ usuario_id: req.usuario._id, eliminado: { $ne: true } }).sort(MAS_RECIENTES));
}

/** GET /api/cuestionarios/:id — el dueño (o un administrador). */
async function obtener(req, res) {
    const c = await Cuestionario.findOne({ _id: idValido(req.params.id, 'El cuestionario no existe.'), eliminado: { $ne: true } });
    if (!c || (!esDueno(c, req.usuario) && req.usuario.rol !== 'administrador')) throw ApiError.noExiste('El cuestionario no existe.');
    res.json(c);
}

/**
 * PUT /api/cuestionarios/:id (docente) — crea o actualiza el propio cuestionario.
 * Cuerpo: { titulo_trabajo, respuestas:[{pregunta_codigo, respuesta}], estado: "abandonado"|"finalizado" }
 * El id lo genera el frontend al iniciar (24 hex) para poder autoguardar desde la primera respuesta.
 * El servidor toma el texto de cada pregunta del banco y recalcula puntajes y recomendación.
 */
async function guardar(req, res) {
    const id = idValido(req.params.id, 'El cuestionario no existe.');
    const body = req.body || {};
    const existente = await Cuestionario.findById(id);
    if (existente && (!esDueno(existente, req.usuario) || existente.eliminado)) throw ApiError.noExiste('El cuestionario ya no existe.');
    if (existente?.estado === 'finalizado') throw ApiError.conflicto('Este cuestionario ya fue finalizado y no se puede modificar.', 'FINALIZADO');

    const titulo = texto(body.titulo_trabajo) || existente?.titulo_trabajo || '';
    if (titulo.length < 5) throw ApiError.solicitud('El título del trabajo debe tener al menos 5 caracteres.');

    const [preguntas, formularios] = await Promise.all([
        Pregunta.find({ activo: true }).sort({ orden: 1, codigo: 1 }).lean(),
        Formulario.find({ eliminado: { $ne: true } }).lean()
    ]);

    // Solo respuestas válidas a preguntas activas, una por pregunta, en el orden del cuestionario
    const recibidas = new Map();
    (Array.isArray(body.respuestas) ? body.respuestas : []).forEach((r) => {
        const valor = respuesta(r?.respuesta);
        if (valor) recibidas.set(String(r?.pregunta_codigo), valor);
    });
    const respuestas = preguntas
        .filter((p) => recibidas.has(p.codigo))
        .map((p) => ({ pregunta_codigo: p.codigo, texto_pregunta: p.texto_pregunta, respuesta: recibidas.get(p.codigo) }));

    const finalizar = body.estado === 'finalizado';
    if (finalizar && respuestas.length < preguntas.length) {
        const falta = preguntas.find((p) => !recibidas.has(p.codigo));
        throw ApiError.conflicto(`Falta responder la pregunta ${falta.codigo}.`, 'INCOMPLETO', { pregunta_codigo: falta.codigo });
    }

    const resultado = calcular(respuestas, preguntas, formularios);
    const ahora = new Date();
    const c = existente || new Cuestionario({ _id: id, usuario_id: req.usuario._id, fecha_respuesta: ahora });
    Object.assign(c, {
        titulo_trabajo: titulo,
        respuestas,
        puntaje_acumulado: resultado.puntaje_acumulado,
        porcentaje_por_formulario: resultado.porcentaje_por_formulario,
        // Sin finalizar no hay recomendación (queda como "abandonado" hasta terminar)
        formulario_recomendado: finalizar ? resultado.formulario_recomendado : null,
        estado: finalizar ? 'finalizado' : 'abandonado',
        fecha_ultima_actividad: ahora
    });
    if (finalizar) c.fecha_respuesta = ahora;
    c.markModified('puntaje_acumulado');
    c.markModified('porcentaje_por_formulario');
    await c.save();
    res.status(existente ? 200 : 201).json(c);
}

/** DELETE /api/cuestionarios/:id (docente) — eliminación lógica de un cuestionario propio sin finalizar. */
async function eliminar(req, res) {
    const c = await Cuestionario.findOne({ _id: idValido(req.params.id, 'El cuestionario no existe.'), eliminado: { $ne: true } });
    if (!c || !esDueno(c, req.usuario)) throw ApiError.noExiste('El cuestionario ya no existe.');
    if (c.estado !== 'abandonado') throw ApiError.conflicto('Solo se pueden eliminar cuestionarios sin finalizar.', 'FINALIZADO');
    c.eliminado = true;
    c.fecha_eliminacion = new Date();
    await c.save();
    res.status(204).end();
}

/** GET /api/admin/cuestionarios (admin) — todos, incluidos los descartados (para estadísticas). */
async function todos(_req, res) {
    res.json(await Cuestionario.find().sort(MAS_RECIENTES));
}

module.exports = { misCuestionarios, obtener, guardar, eliminar, todos };

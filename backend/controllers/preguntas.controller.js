const Pregunta = require('../models/Pregunta');
const Formulario = require('../models/Formulario');
const ApiError = require('../utils/ApiError');
const { texto, normalizar, respuesta, idValido, validarTextoPregunta } = require('../utils/validar');
const { exigirCambioValido } = require('../services/reglas.service');

const ORDEN = { orden: 1, codigo: 1 };

async function siguienteCodigoPregunta() {
    // "Agregar la pregunta a la BD al id contador = max()+1" (DFD Banco de preguntas)
    const todas = await Pregunta.find({}, { codigo: 1 }).lean();
    const max = todas.reduce((m, p) => Math.max(m, Number(p.codigo.replace(/\D/g, '')) || 0), 0);
    return 'P' + String(max + 1).padStart(3, '0');
}

/** GET /api/preguntas[?activas=1] (autenticado). El docente solo recibe las activas. */
async function listar(req, res) {
    const soloActivas = req.query.activas === '1' || req.usuario.rol !== 'administrador';
    res.json(await Pregunta.find(soloActivas ? { activo: true } : {}).sort(ORDEN));
}

/** GET /api/preguntas/siguiente-codigo (admin) */
async function siguienteCodigo(_req, res) {
    res.json({ codigo: await siguienteCodigoPregunta() });
}

/** GET /api/preguntas/:id (admin) */
async function obtener(req, res) {
    const p = await Pregunta.findById(idValido(req.params.id, 'La pregunta no existe.'));
    if (!p) throw ApiError.noExiste('La pregunta ya no existe en el banco.');
    res.json(p);
}

/** Valida y limpia los campos editables de una pregunta. */
async function leerDatos(body, idActual = null) {
    const datos = {
        texto_pregunta: validarTextoPregunta(body.texto_pregunta),
        orden: Number(body.orden),
        formulario_apoyado: texto(body.formulario_apoyado) || null,
        respuesta_apoyo: respuesta(body.respuesta_apoyo),
        activo: body.activo !== false
    };
    if (!Number.isInteger(datos.orden) || datos.orden < 1 || datos.orden > 999) {
        throw ApiError.solicitud('El orden debe ser un número entero mayor que 0.');
    }
    if (!datos.respuesta_apoyo) throw ApiError.solicitud('La respuesta de apoyo debe ser "sí" o "no".');
    if (!datos.formulario_apoyado) throw ApiError.solicitud('Elija el formulario que apoya la pregunta.');
    if (!(await Formulario.exists({ codigo: datos.formulario_apoyado, eliminado: { $ne: true } }))) {
        throw ApiError.solicitud(`El formulario F-${datos.formulario_apoyado} no existe.`);
    }

    // No se permiten dos preguntas con el mismo texto
    const clave = normalizar(datos.texto_pregunta);
    const todas = await Pregunta.find({}, { texto_pregunta: 1 }).lean();
    if (todas.some((p) => String(p._id) !== String(idActual) && normalizar(p.texto_pregunta) === clave)) {
        throw ApiError.conflicto('Ya existe una pregunta con ese texto en el banco.', 'DUPLICADO');
    }
    return datos;
}

/** Comprueba el rango 5–10 por formulario con el banco completo antes y después del cambio. */
async function validarRango(antes, despues) {
    const formularios = await Formulario.find().lean();
    exigirCambioValido(antes, despues, formularios);
}

/** POST /api/preguntas (admin) */
async function crear(req, res) {
    const datos = await leerDatos(req.body || {});
    const antes = await Pregunta.find().lean();
    await validarRango(antes, [...antes, datos]);

    const nueva = await Pregunta.create({
        ...datos,
        codigo: await siguienteCodigoPregunta(),
        desactivada_por_formulario: null
    });
    res.status(201).json(nueva);
}

/** PUT /api/preguntas/:id (admin) — editar texto, orden, estado y formulario que apoya. */
async function actualizar(req, res) {
    const id = idValido(req.params.id, 'La pregunta no existe.');
    const p = await Pregunta.findById(id);
    if (!p) throw ApiError.noExiste('La pregunta ya no existe en el banco.');

    const datos = await leerDatos(req.body || {}, id);
    const antes = await Pregunta.find().lean();
    const despues = antes.map((x) => (String(x._id) === id ? { ...x, ...datos } : x));
    await validarRango(antes, despues);

    Object.assign(p, datos);
    // Una pregunta activada a mano deja de depender de la reactivación de su formulario
    if (datos.activo) p.desactivada_por_formulario = null;
    await p.save();
    res.json(p);
}

/** DELETE /api/preguntas/:id (admin) */
async function eliminar(req, res) {
    const id = idValido(req.params.id, 'La pregunta no existe.');
    const antes = await Pregunta.find().lean();
    if (!antes.some((x) => String(x._id) === id)) throw ApiError.noExiste('La pregunta ya no existe en el banco.');
    await validarRango(antes, antes.filter((x) => String(x._id) !== id));
    await Pregunta.deleteOne({ _id: id });
    res.status(204).end();
}

module.exports = { listar, siguienteCodigo, obtener, crear, actualizar, eliminar };

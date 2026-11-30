const Formulario = require('../models/Formulario');
const Pregunta = require('../models/Pregunta');
const BorradorFormulario = require('../models/BorradorFormulario');
const ApiError = require('../utils/ApiError');
const { texto, textoPregunta, normalizar, respuesta, validarTextoPregunta } = require('../utils/validar');
const { MIN_PREGUNTAS_FORMULARIO: MIN, MAX_PREGUNTAS_FORMULARIO: MAX } = require('../config/constantes');

const escaparRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

async function buscarVigente(codigo) {
    const f = await Formulario.findOne({ codigo: String(codigo), eliminado: { $ne: true } });
    if (!f) throw ApiError.noExiste('El formulario no existe.');
    return f;
}

/** Siguiente número de pregunta y de orden (P0xx). */
async function siguientesPregunta() {
    const preguntas = await Pregunta.find({}, { codigo: 1, orden: 1 }).lean();
    return {
        numero: preguntas.reduce((m, p) => Math.max(m, Number(p.codigo.replace(/\D/g, '')) || 0), 0),
        orden: preguntas.reduce((m, p) => Math.max(m, Number(p.orden) || 0), 0)
    };
}

/* ---------------------------------------------------------------------
   Catálogo
   --------------------------------------------------------------------- */

/** GET /api/formularios[?incluirEliminados=1]  (público: la landing lo muestra) */
async function listar(req, res) {
    const incluir = req.query.incluirEliminados === '1' || req.query.incluirEliminados === 'true';
    const filtro = incluir ? {} : { eliminado: { $ne: true } };
    res.json(await Formulario.find(filtro).sort({ codigo: 1 }));
}

/** GET /api/formularios/siguiente-codigo (admin) — max()+1, contando los eliminados (su código queda reservado). */
async function siguienteCodigo(_req, res) {
    const todos = await Formulario.find({}, { codigo: 1 }).lean();
    const max = todos.reduce((m, f) => Math.max(m, Number(f.codigo) || 0), 0);
    res.json({ codigo: String(max + 1).padStart(3, '0') });
}

/** PATCH /api/formularios/:codigo (admin) — nombre y descripción. */
async function actualizar(req, res) {
    const f = await buscarVigente(req.params.codigo);
    const nombre = texto(req.body?.nombre);
    const descripcion = texto(req.body?.descripcion);
    if (nombre.length < 3 || descripcion.length < 10) {
        throw ApiError.solicitud('Complete el nombre y una descripción de al menos 10 caracteres.');
    }
    const repetido = await Formulario.exists({
        codigo: { $ne: f.codigo },
        eliminado: { $ne: true },
        nombre: { $regex: `^${escaparRegex(nombre)}$`, $options: 'i' }
    });
    if (repetido) throw ApiError.conflicto('Ya existe un formulario con ese nombre.', 'DUPLICADO');
    f.nombre = nombre;
    f.descripcion = descripcion;
    await f.save();
    res.json(f);
}

/**
 * POST /api/formularios/:codigo/desactivar (admin)
 * Desactiva el formulario y las preguntas activas que lo apoyan, marcándolas para
 * reactivarlas junto con él.
 */
async function desactivar(req, res) {
    const f = await buscarVigente(req.params.codigo);
    if (!f.activo) throw ApiError.conflicto(`El formulario ${f.codigo} ya está desactivado.`);
    const otrosActivos = await Formulario.countDocuments({ activo: true, eliminado: { $ne: true }, codigo: { $ne: f.codigo } });
    if (!otrosActivos) throw ApiError.conflicto('Debe quedar al menos un formulario disponible para recomendar.', 'ULTIMO');

    const r = await Pregunta.updateMany(
        { formulario_apoyado: f.codigo, activo: true },
        { $set: { activo: false, desactivada_por_formulario: f.codigo } }
    );
    f.activo = false;
    await f.save();
    res.json({ formulario: f, preguntasDesactivadas: r.modifiedCount });
}

/**
 * POST /api/formularios/:codigo/reactivar (admin)  { ids: [...] }
 * Activa el formulario y las preguntas indicadas (deben ser de las que se apagaron con él),
 * sin pasar de MAX preguntas activas. Las demás pierden la marca y quedan inactivas.
 */
async function reactivar(req, res) {
    const f = await buscarVigente(req.params.codigo);
    if (f.activo) throw ApiError.conflicto(`El formulario ${f.codigo} ya está activo.`);
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : [];

    const marcadas = await Pregunta.find({ desactivada_por_formulario: f.codigo, activo: false });
    const validas = new Set(marcadas.map((p) => String(p._id)));
    if (ids.some((id) => !validas.has(id))) {
        throw ApiError.solicitud('Solo se pueden reactivar las preguntas que se desactivaron junto con el formulario.');
    }
    const activas = await Pregunta.countDocuments({ formulario_apoyado: f.codigo, activo: true });
    if (activas + ids.length > MAX) {
        throw ApiError.conflicto(`F-${f.codigo} puede tener como máximo ${MAX} preguntas activas.`, 'RANGO');
    }

    if (ids.length) await Pregunta.updateMany({ _id: { $in: ids } }, { $set: { activo: true } });
    await Pregunta.updateMany({ desactivada_por_formulario: f.codigo }, { $set: { desactivada_por_formulario: null } });
    f.activo = true;
    await f.save();
    res.json({ formulario: f, preguntasReactivadas: ids.length, preguntasActivas: activas + ids.length });
}

/**
 * DELETE /api/formularios/:codigo (admin)
 * Eliminación lógica del formulario + borrado de TODAS sus preguntas (activas o no).
 */
async function eliminar(req, res) {
    const f = await buscarVigente(req.params.codigo);
    const otrosActivos = await Formulario.countDocuments({ activo: true, eliminado: { $ne: true }, codigo: { $ne: f.codigo } });
    if (!otrosActivos) throw ApiError.conflicto('Debe quedar al menos un formulario disponible para recomendar.', 'ULTIMO');

    const r = await Pregunta.deleteMany({ formulario_apoyado: f.codigo });
    f.activo = false;
    f.eliminado = true;
    f.fecha_eliminacion = new Date();
    await f.save();
    res.json({ preguntasEliminadas: r.deletedCount });
}

/**
 * POST /api/formularios (admin)  { codigo, nombre, descripcion, preguntas:[{texto_pregunta, respuesta_apoyo}] }
 * Crea el formulario y sus 5 a 10 preguntas (todas apoyan al formulario nuevo) y borra el borrador.
 */
async function crear(req, res) {
    const b = req.body || {};
    const codigo = texto(b.codigo);
    const nombre = texto(b.nombre);
    const descripcion = texto(b.descripcion);

    if (!/^\d{3}$/.test(codigo)) throw ApiError.solicitud('El código debe tener 3 dígitos, por ejemplo 005.', 'CODIGO');
    const mismoCodigo = await Formulario.findOne({ codigo });
    if (mismoCodigo) {
        throw ApiError.conflicto(mismoCodigo.eliminado
            ? `El código ${codigo} perteneció a un formulario eliminado y no se puede reutilizar.`
            : `Ya existe un formulario con el código ${codigo}.`, 'DUPLICADO');
    }
    if (nombre.length < 3) throw ApiError.solicitud('Escriba el nombre oficial del formulario.', 'DATOS');
    const nombreRepetido = await Formulario.exists({
        eliminado: { $ne: true },
        nombre: { $regex: `^${escaparRegex(nombre)}$`, $options: 'i' }
    });
    if (nombreRepetido) throw ApiError.conflicto('Ya existe un formulario con ese nombre.', 'DATOS');
    if (descripcion.length < 10) throw ApiError.solicitud('Escriba una descripción de al menos 10 caracteres.', 'DATOS');

    const preguntas = Array.isArray(b.preguntas) ? b.preguntas : [];
    if (preguntas.length < MIN || preguntas.length > MAX) {
        throw ApiError.solicitud(`El formulario necesita entre ${MIN} y ${MAX} preguntas (tiene ${preguntas.length}).`, 'INCOMPLETO');
    }
    const banco = new Set((await Pregunta.find({}, { texto_pregunta: 1 }).lean()).map((p) => normalizar(p.texto_pregunta)));
    const vistas = new Set();
    const limpias = preguntas.map((q, i) => {
        let t;
        try { t = validarTextoPregunta(q?.texto_pregunta); }
        catch (e) { throw ApiError.solicitud(`Pregunta ${i + 1}: ${e.message}`, 'INCOMPLETO'); }
        const n = normalizar(t);
        if (banco.has(n)) throw ApiError.conflicto(`Pregunta ${i + 1}: ya existe en el banco de preguntas.`, 'INCOMPLETO');
        if (vistas.has(n)) throw ApiError.conflicto(`Pregunta ${i + 1}: está repetida en este formulario.`, 'INCOMPLETO');
        vistas.add(n);
        return { texto_pregunta: t, respuesta_apoyo: respuesta(q?.respuesta_apoyo) === 'no' ? 'no' : 'sí' };
    });

    const formulario = await Formulario.create({ codigo, nombre, descripcion, activo: true });
    try {
        let { numero, orden } = await siguientesPregunta();
        await Pregunta.insertMany(limpias.map((q) => ({
            codigo: 'P' + String(++numero).padStart(3, '0'),
            texto_pregunta: q.texto_pregunta,
            orden: ++orden,
            formulario_apoyado: codigo, // al crearlo, todas apoyan al formulario nuevo
            respuesta_apoyo: q.respuesta_apoyo,
            activo: true,
            desactivada_por_formulario: null
        })));
    } catch (err) {
        await Formulario.deleteOne({ _id: formulario._id }); // deshacer: sin preguntas no puede existir
        throw err;
    }
    await BorradorFormulario.deleteMany({});
    res.status(201).json(formulario);
}

/* ---------------------------------------------------------------------
   Borrador (uno solo a la vez, compartido por los administradores)
   --------------------------------------------------------------------- */

/** GET /api/formularios/borrador (admin) → borrador o null */
async function obtenerBorrador(_req, res) {
    res.json(await BorradorFormulario.findOne().sort({ fecha_modificacion: -1 }));
}

/** PUT /api/formularios/borrador (admin) — guarda (crea o reemplaza) el borrador. */
async function guardarBorrador(req, res) {
    const b = req.body || {};
    const preguntas = (Array.isArray(b.preguntas) ? b.preguntas : []).slice(0, MAX).map((q) => ({
        texto_pregunta: textoPregunta(q?.texto_pregunta).slice(0, 300),
        respuesta_apoyo: respuesta(q?.respuesta_apoyo) === 'no' ? 'no' : 'sí'
    }));
    const paso = Math.min(2, Math.max(0, Number(b.paso) || 0));
    const datos = {
        codigo: texto(b.codigo).slice(0, 3),
        nombre: texto(b.nombre).slice(0, 100),
        descripcion: texto(b.descripcion).slice(0, 400),
        preguntas,
        paso,
        paso_max: Math.min(2, Math.max(paso, Number(b.paso_max) || 0))
    };
    const borrador = await BorradorFormulario.findOneAndUpdate(
        {},
        { $set: datos, $setOnInsert: { creado_por: req.usuario._id } },
        { upsert: true, returnDocument: 'after', sort: { fecha_modificacion: -1 } }
    );
    res.json(borrador);
}

/** DELETE /api/formularios/borrador (admin) */
async function descartarBorrador(_req, res) {
    await BorradorFormulario.deleteMany({});
    res.status(204).end();
}

module.exports = {
    listar, siguienteCodigo, actualizar, desactivar, reactivar, eliminar, crear,
    obtenerBorrador, guardarBorrador, descartarBorrador
};

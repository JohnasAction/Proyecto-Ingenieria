const { Schema, model } = require('mongoose');
const { RESPUESTAS } = require('../config/constantes');

/* Colección CUESTIONARIOS_RESPONDIDOS. Campos agregados al documento:
   titulo_trabajo, fecha_ultima_actividad (en curso / abandonado) y
   eliminado + fecha_eliminacion (eliminación lógica para la tasa de abandono). */
const respuestaSchema = new Schema({
    pregunta_codigo: { type: String, required: true },
    texto_pregunta: { type: String, required: true },
    respuesta: { type: String, enum: RESPUESTAS, required: true }
}, { _id: false });

const cuestionarioSchema = new Schema({
    usuario_id: { type: Schema.Types.ObjectId, ref: 'Usuario', required: true, index: true },
    titulo_trabajo: { type: String, required: true, trim: true, maxlength: 200 },
    fecha_respuesta: { type: Date, default: Date.now },
    fecha_ultima_actividad: { type: Date, default: Date.now },
    respuestas: { type: [respuestaSchema], default: [] },
    // { "001": 3, ... } y { "001": 60, ... }
    puntaje_acumulado: { type: Schema.Types.Mixed, default: {} },
    porcentaje_por_formulario: { type: Schema.Types.Mixed, default: {} },
    // Código ganador, varios separados por coma si hay empate ("001,002,003"), o null
    formulario_recomendado: { type: String, default: null },
    estado: { type: String, enum: ['finalizado', 'abandonado'], default: 'abandonado' },
    eliminado: { type: Boolean, default: false },
    fecha_eliminacion: { type: Date, default: null }
}, { collection: 'cuestionarios_respondidos', versionKey: false, minimize: false });

module.exports = model('Cuestionario', cuestionarioSchema);

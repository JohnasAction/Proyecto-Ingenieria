const { Schema, model } = require('mongoose');
const { RESPUESTAS } = require('../config/constantes');

/* Colección PREGUNTAS. Modelo acordado con el equipo: cada pregunta apoya a UN formulario
   (`formulario_apoyado`) cuando el docente da UNA respuesta (`respuesta_apoyo`).
   Reemplaza a `logica_decision` del documento. */
const preguntaSchema = new Schema({
    codigo: { type: String, required: true, unique: true, match: /^P\d{3,}$/ },
    texto_pregunta: { type: String, required: true, trim: true, maxlength: 300 },
    orden: { type: Number, required: true, min: 1 },
    formulario_apoyado: { type: String, default: null },
    respuesta_apoyo: { type: String, enum: RESPUESTAS, default: 'sí' },
    activo: { type: Boolean, default: true },
    // Código del formulario que la desactivó al desactivarse él (para reactivarla junto con él)
    desactivada_por_formulario: { type: String, default: null }
}, {
    collection: 'preguntas',
    versionKey: false,
    timestamps: { createdAt: 'fecha_creacion', updatedAt: 'fecha_modificacion' }
});

preguntaSchema.index({ formulario_apoyado: 1, activo: 1 });

module.exports = model('Pregunta', preguntaSchema);

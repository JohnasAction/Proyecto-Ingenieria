const { Schema, model } = require('mongoose');
const { RESPUESTAS } = require('../config/constantes');

/* Borrador del asistente "Agregar formulario". Solo existe uno a la vez y no cuenta
   para nada (landing, docentes, cálculo) hasta que se crea el formulario. */
const borradorSchema = new Schema({
    codigo: { type: String, default: '' },
    nombre: { type: String, default: '' },
    descripcion: { type: String, default: '' },
    preguntas: {
        type: [new Schema({
            texto_pregunta: { type: String, default: '' },
            respuesta_apoyo: { type: String, enum: RESPUESTAS, default: 'sí' }
        }, { _id: false })],
        default: []
    },
    paso: { type: Number, default: 0 },      // 0 datos, 1 preguntas, 2 revisar
    paso_max: { type: Number, default: 0 },
    creado_por: { type: Schema.Types.ObjectId, ref: 'Usuario' }
}, {
    collection: 'borradores_formulario',
    versionKey: false,
    timestamps: { createdAt: 'fecha_creacion', updatedAt: 'fecha_modificacion' }
});

module.exports = model('BorradorFormulario', borradorSchema);

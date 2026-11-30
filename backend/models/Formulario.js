const { Schema, model } = require('mongoose');

/* Colección FORMULARIOS. `eliminado` / `fecha_eliminacion` son agregados: un formulario
   eliminado se conserva para que los resultados históricos sigan mostrando su nombre,
   y su código no se vuelve a usar. */
const formularioSchema = new Schema({
    codigo: { type: String, required: true, unique: true, match: /^\d{3}$/ },
    nombre: { type: String, required: true, trim: true, maxlength: 100 },
    descripcion: { type: String, required: true, trim: true, maxlength: 400 },
    activo: { type: Boolean, default: true },
    eliminado: { type: Boolean, default: false },
    fecha_eliminacion: { type: Date, default: null }
}, { collection: 'formularios', versionKey: false });

module.exports = model('Formulario', formularioSchema);

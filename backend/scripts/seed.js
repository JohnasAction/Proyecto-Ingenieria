/* =====================================================================
   Carga los datos iniciales en MongoDB.
     npm run seed        → solo si la base está vacía (no toca datos existentes)
     npm run seed:reset  → BORRA todas las colecciones del sistema y vuelve a sembrar
   Crea: 4 formularios, 20 preguntas del Anexo, un administrador, un docente de
   demostración con las 2 pruebas del documento y 2 cuestionarios sin finalizar.
   ===================================================================== */
const mongoose = require('mongoose');
const env = require('../config/env');
const conectarDB = require('../config/db');
const Usuario = require('../models/Usuario');
const Formulario = require('../models/Formulario');
const Pregunta = require('../models/Pregunta');
const Cuestionario = require('../models/Cuestionario');
const BorradorFormulario = require('../models/BorradorFormulario');
const { calcular } = require('../services/decision.service');
const { hashContrasena } = require('../services/auth.service');
const { FORMULARIOS_SEMILLA, PREGUNTAS_SEMILLA, PRUEBAS_VALIDACION } = require('./datos-semilla');

const MODELOS = [Usuario, Formulario, Pregunta, Cuestionario, BorradorFormulario];

const ADMIN = {
    correo: (process.env.SEED_ADMIN_CORREO || 'admin.dvus@unah.edu.hn').toLowerCase(),
    contrasena: process.env.SEED_ADMIN_CONTRASENA || 'Admin2026',
    nombre: 'Administrador DVUS'
};
const DOCENTE = {
    correo: 'carlos.mendez@unah.edu.hn',
    contrasena: process.env.SEED_DOCENTE_CONTRASENA || 'Docente2026',
    nombre: 'Dr. Carlos Méndez'
};

async function sembrar() {
    const reset = process.argv.includes('--reset');
    await conectarDB();

    if (reset) {
        console.log('[seed] --reset: borrando colecciones del sistema…');
        for (const M of MODELOS) await M.deleteMany({});
    } else if (await Usuario.exists({}) || await Formulario.exists({})) {
        console.log('[seed] La base ya tiene datos; no se cambió nada. Use "npm run seed:reset" para reiniciarla.');
        return;
    }
    for (const M of MODELOS) await M.syncIndexes();

    const formularios = await Formulario.insertMany(FORMULARIOS_SEMILLA.map((f) => ({ ...f, activo: true })));

    // Cada pregunta del Anexo apoya a su formulario cuando el docente responde "sí"
    const preguntas = await Pregunta.insertMany(PREGUNTAS_SEMILLA.map(([formulario, texto], i) => ({
        codigo: 'P' + String(i + 1).padStart(3, '0'),
        texto_pregunta: texto,
        orden: i + 1,
        formulario_apoyado: formulario,
        respuesta_apoyo: 'sí',
        activo: true
    })));

    const [admin, docente] = await Usuario.insertMany([
        { correo_institucional: ADMIN.correo, nombre: ADMIN.nombre, rol: 'administrador', 'contraseña_hash': await hashContrasena(ADMIN.contrasena) },
        { correo_institucional: DOCENTE.correo, nombre: DOCENTE.nombre, rol: 'docente', 'contraseña_hash': await hashContrasena(DOCENTE.contrasena), fecha_registro: new Date('2026-01-15T00:00:00Z') }
    ]);

    const base = preguntas.map((p) => p.toObject());
    const forms = formularios.map((f) => f.toObject());
    const respuestasDe = (valores) => base.slice(0, valores.length).map((p, i) => ({
        pregunta_codigo: p.codigo,
        texto_pregunta: p.texto_pregunta,
        respuesta: valores[i] === 's' || valores[i] === 'sí' ? 'sí' : 'no'
    }));

    // Historial demo: las dos pruebas de validación del documento
    const cuestionarios = PRUEBAS_VALIDACION.map((prueba) => {
        const respuestas = respuestasDe(prueba.resp);
        return {
            usuario_id: docente._id,
            titulo_trabajo: prueba.titulo,
            fecha_respuesta: new Date(prueba.fecha),
            fecha_ultima_actividad: new Date(prueba.fecha),
            respuestas,
            ...calcular(respuestas, base, forms),
            estado: 'finalizado'
        };
    });

    // Dos sin terminar: uno "en curso" (5 días) y uno "abandonado" (12 días sin actividad)
    const parcial = (titulo, dias, valores) => {
        const respuestas = respuestasDe(valores);
        const fecha = new Date(Date.now() - dias * 86400000);
        return {
            usuario_id: docente._id,
            titulo_trabajo: titulo,
            fecha_respuesta: fecha,
            fecha_ultima_actividad: fecha,
            respuestas,
            ...calcular(respuestas, base, forms),
            formulario_recomendado: null,
            estado: 'abandonado'
        };
    };
    cuestionarios.push(parcial('Diagnóstico comunitario en La Paz, Comayagua', 5, ['n', 'n', 's', 's', 'n', 'n']));
    cuestionarios.push(parcial('Brigada odontológica integral escolar en Tegucigalpa', 12, ['n', 's', 's']));
    await Cuestionario.insertMany(cuestionarios);

    console.log(`[seed] Base "${env.MONGODB_DB}" lista:`);
    console.log(`       ${formularios.length} formularios, ${preguntas.length} preguntas, ${cuestionarios.length} cuestionarios.`);
    console.log(`       Administrador: ${admin.correo_institucional} / ${ADMIN.contrasena}`);
    console.log(`       Docente demo:  ${docente.correo_institucional} / ${DOCENTE.contrasena}`);
    const p1 = cuestionarios[0];
    console.log(`       Prueba 1 → ${p1.formulario_recomendado} (${JSON.stringify(p1.porcentaje_por_formulario)})`);
}

sembrar()
    .catch((err) => { console.error('[seed] Error:', err.message); process.exitCode = 1; })
    .finally(() => mongoose.disconnect());

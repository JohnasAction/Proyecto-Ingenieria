/* Datos semilla del Sistema DVUS: los 4 formularios del documento, las 20 preguntas
   del Anexo "Preguntas de filtro" y las respuestas de las 2 pruebas de validación.
   (Antes vivían en frontend/js/controlador.js.) */

const FORMULARIOS_SEMILLA = [
    {
        codigo: '001',
        nombre: 'Proyectos de Desarrollo Local',
        descripcion: 'Iniciativas de mediano y largo plazo con una comunidad o institución contraparte, formalizadas por carta o convenio, que buscan resolver una problemática social, económica, ambiental o territorial.'
    },
    {
        codigo: '002',
        nombre: 'Asesorías y Consultorías',
        descripcion: 'Asistencia técnica especializada que entrega un producto de consultoría (informe técnico, diagnóstico, diseño, plan o dictamen) que la contraparte usa de forma independiente.'
    },
    {
        codigo: '003',
        nombre: 'Prestación de Servicios',
        descripcion: 'Servicios que utilizan infraestructura, laboratorios o equipos de la UNAH, con logística operativa (reservas, citas, instalaciones) y posible generación de ingresos.'
    },
    {
        codigo: '004',
        nombre: 'Prácticas Educativas',
        descripcion: 'Actividades que forman parte del contenido curricular de una asignatura o práctica de posgrado matriculada, en las que los estudiantes reciben una calificación académica.'
    }
];

/* Banco de 20 preguntas del Anexo "Preguntas de filtro", en el orden del
   instrumento aplicado (preguntas 5 a 24). Cada pregunta pertenece al
   bloque de un formulario: si la respuesta es "sí" suma 20 a ese
   formulario; si es "no" no suma. */
const PREGUNTAS_SEMILLA = [
    ['004', '¿La actividad forma parte del contenido curricular de una asignatura específica (o práctica de posgrado) ya matriculada en el período actual?'],
    ['002', '¿La actividad consiste principalmente en brindar asesoría, consultoría o asistencia técnica especializada?'],
    ['003', '¿La actividad consiste principalmente en prestar un servicio utilizando infraestructura, laboratorios, equipos o recursos institucionales de la UNAH?'],
    ['001', '¿La finalidad principal es ejecutar un proyecto de vinculación que busca resolver una problemática de una comunidad o institución?'],
    ['004', '¿La actividad forma parte de una asignatura o práctica de posgrado oficialmente programada?'],
    ['004', '¿Los estudiantes recibirán una calificación por esta actividad?'],
    ['004', '¿Existe una sección de clase con matrícula registrada para los participantes?'],
    ['004', '¿La actividad forma parte del plan de estudios y no corresponde únicamente a voluntariado o servicio social?'],
    ['002', '¿La actividad generará un producto de consultoría específico (informe técnico, diagnóstico, diseño, plan o dictamen) que la contraparte podrá usar de forma independiente, sin que la universidad participe en su implementación posterior?'],
    ['002', '¿El resultado principal será un informe técnico, diagnóstico, diseño, plan o dictamen profesional?'],
    ['002', '¿La organización beneficiaria recibe un servicio profesional específico y no participa como socia del proyecto?'],
    ['002', '¿La finalidad principal es resolver un problema técnico mediante conocimiento especializado?'],
    ['003', '¿La actividad consiste en prestar un servicio utilizando infraestructura, laboratorios, equipos o recursos tecnológicos de la UNAH?'],
    ['003', '¿Será necesario administrar reservas, citas, uso de instalaciones o logística operativa para prestar el servicio?'],
    ['003', '¿La actividad puede generar ingresos por la prestación del servicio?'],
    ['003', '¿Los beneficiarios reciben un servicio institucional más que una asesoría especializada?'],
    ['001', '¿El objetivo principal es resolver una problemática social, económica, ambiental o territorial?'],
    ['001', '¿La actividad busca generar impacto en una comunidad o población beneficiaria durante un período determinado?'],
    ['001', '¿Existe una contraparte con la que se desarrolla el proyecto mediante carta o convenio?'],
    ['001', '¿El propósito principal es desarrollar un proyecto de vinculación con impacto comunitario y no prestar un servicio o consultoría?']
];

/* Respuestas de las dos pruebas de validación del documento (Anexos),
   en el mismo orden que PREGUNTAS_SEMILLA ('s' = sí, 'n' = no). */
const PRUEBAS_VALIDACION = [
    {
        titulo: 'Vinculación Universidad–Empresa y Articulación Académica CCIT–UNAH (Ingeniería)',
        fecha: '2026-07-28T20:00:00Z',
        //       P1  P2  P3  P4  P5  P6  P7  P8  P9 P10 P11 P12 P13 P14 P15 P16 P17 P18 P19 P20
        resp: ['s','s','s','s','n','s','s','s','n','s','n','s','s','n','n','n','n','n','n','n']
    },
    {
        titulo: 'Estudio químico de muestra de café para identificación de defectos',
        fecha: '2026-08-02T15:30:00Z',
        resp: ['n','s','s','n','n','n','n','n','s','s','n','s','s','s','n','s','s','s','s','s']
    }
];

module.exports = { FORMULARIOS_SEMILLA, PREGUNTAS_SEMILLA, PRUEBAS_VALIDACION };

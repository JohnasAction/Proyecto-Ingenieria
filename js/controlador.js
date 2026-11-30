/* =====================================================================
   Sistema DVUS — Controlador del frontend
   ---------------------------------------------------------------------
   Estructura del archivo:
     1. Utilidades
     2. Configuración y datos semilla (mismos campos que las colecciones
        MongoDB del documento de análisis: USUARIOS, FORMULARIOS,
        PREGUNTAS, CUESTIONARIOS_RESPONDIDOS)
     3. Store (localStorage) + Api  → al conectar el backend solo se
        reemplazan los métodos de `Api` por llamadas fetch().
     4. Lógica de decisión (puntaje y recomendación)
     5. Componentes globales (toast, modal)
     6. Router (hash) y sesión
     7. Vistas: landing, auth, docente, administrador
   ===================================================================== */
'use strict';

/* =====================================================================
   1. UTILIDADES
   ===================================================================== */
const $ = (sel, ctx = document) => ctx.querySelector(sel);
const $$ = (sel, ctx = document) => [...ctx.querySelectorAll(sel)];

const esc = (valor) => String(valor ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[c]));

/** Genera un identificador de 24 caracteres hex (similar a un ObjectId). */
function nuevoId() {
    const bytes = new Uint8Array(12);
    crypto.getRandomValues(bytes);
    return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Hash SHA-256 de la contraseña. En el backend se usará bcrypt. */
async function hashTexto(texto) {
    if (window.crypto?.subtle) {
        const datos = new TextEncoder().encode(texto);
        const buffer = await crypto.subtle.digest('SHA-256', datos);
        return 'sha256$' + [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');
    }
    // Respaldo para contextos sin crypto.subtle (no seguro, solo demo)
    let h = 0;
    for (const ch of texto) h = (Math.imul(31, h) + ch.charCodeAt(0)) | 0;
    return 'demo$' + (h >>> 0).toString(16);
}

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic'];

function fechaCorta(iso) {
    const d = new Date(iso);
    return `${String(d.getDate()).padStart(2, '0')} ${MESES_CORTOS[d.getMonth()]} ${d.getFullYear()}`;
}

function fechaLarga(iso) {
    return new Date(iso).toLocaleDateString('es-HN', { day: 'numeric', month: 'long', year: 'numeric' });
}

function fechaHora(iso) {
    const d = new Date(iso);
    const hora = d.toLocaleTimeString('es-HN', { hour: '2-digit', minute: '2-digit', hour12: false });
    return `${fechaCorta(iso)}, ${hora}`;
}

/** "Hace 5 días", "Hace 2 semanas", etc. */
function haceCuanto(iso) {
    const rtf = new Intl.RelativeTimeFormat('es', { numeric: 'auto' });
    const seg = Math.round((new Date(iso) - Date.now()) / 1000);
    const abs = Math.abs(seg);
    const tabla = [
        [60, 'second', 1], [3600, 'minute', 60], [86400, 'hour', 3600],
        [604800, 'day', 86400], [2629800, 'week', 604800], [31557600, 'month', 2629800]
    ];
    for (const [limite, unidad, div] of tabla) {
        if (abs < limite) {
            const txt = rtf.format(Math.round(seg / div), unidad);
            return txt.charAt(0).toUpperCase() + txt.slice(1);
        }
    }
    const txt = rtf.format(Math.round(seg / 31557600), 'year');
    return txt.charAt(0).toUpperCase() + txt.slice(1);
}

function iniciales(nombre) {
    const partes = String(nombre).replace(/^(dr|dra|ing|lic|msc|mtr)\.?\s+/i, '').trim().split(/\s+/);
    return ((partes[0]?.[0] || '') + (partes[1]?.[0] || '')).toUpperCase() || '?';
}

const redondear = (n) => Math.round(n * 10) / 10;
const fmtPct = (n) => `${Number.isInteger(n) ? n : n.toFixed(1)}%`;

/** Lista legible: "001, 002 y 003" */
function listaY(items) {
    if (items.length <= 1) return items.join('');
    return items.slice(0, -1).join(', ') + ' y ' + items[items.length - 1];
}

/** Anima un número de 0 al valor indicado. */
function contarHasta(el, valor, sufijo = '%', duracion = 900) {
    const reducido = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducido) { el.textContent = fmtPct(valor); return; }
    const inicio = performance.now();
    const paso = (t) => {
        const p = Math.min(1, (t - inicio) / duracion);
        const eased = 1 - Math.pow(1 - p, 3);
        const actual = valor * eased;
        el.textContent = p < 1 ? `${Math.round(actual)}${sufijo}` : fmtPct(valor);
        if (p < 1) requestAnimationFrame(paso);
    };
    requestAnimationFrame(paso);
}

/* =====================================================================
   2. CONFIGURACIÓN Y DATOS SEMILLA
   ===================================================================== */
const CONFIG = {
    MIN_PREGUNTAS_FORMULARIO: 5,  // cada formulario activo: mínimo 5 preguntas activas …
    MAX_PREGUNTAS_FORMULARIO: 10, // … y máximo 10 (cada una vale 100 % / n: 5 → 20 %, 10 → 10 %)
    MAX_INTENTOS: 3,            // 3 intentos fallidos …
    BLOQUEO_MS: 2 * 60 * 1000,  // … bloqueo de 2 minutos
    DOMINIO: '@unah.edu.hn',
    POR_PAGINA_HISTORIAL: 5,
    POR_PAGINA_BANCO: 8,
    DIAS_ABANDONO: 7,           // sin terminar y sin actividad por 7 días o más → "abandonado"
    VERSION_SEMILLA: 1
};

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

/* =====================================================================
   3. STORE (localStorage) + API
   ===================================================================== */
const Store = {
    prefijo: 'dvus_',
    leer(col) {
        try { return JSON.parse(localStorage.getItem(this.prefijo + col)) ?? []; }
        catch { return []; }
    },
    guardar(col, datos) {
        localStorage.setItem(this.prefijo + col, JSON.stringify(datos));
    }
};

async function sembrarDatos() {
    if (Number(localStorage.getItem('dvus_semilla')) === CONFIG.VERSION_SEMILLA) return;

    const ahora = new Date().toISOString();
    const formularios = FORMULARIOS_SEMILLA.map((f) => ({ _id: nuevoId(), ...f, activo: true }));

    // Cada pregunta del Anexo apoya a su formulario cuando el docente responde "sí"
    const preguntas = PREGUNTAS_SEMILLA.map(([formulario, texto], i) => {
        return {
            _id: nuevoId(),
            codigo: 'P' + String(i + 1).padStart(3, '0'),
            texto_pregunta: texto,
            orden: i + 1,
            formulario_apoyado: formulario,
            respuesta_apoyo: 'sí',
            activo: true,
            desactivada_por_formulario: null,
            fecha_creacion: '2026-01-10T00:00:00Z',
            fecha_modificacion: '2026-01-10T00:00:00Z'
        };
    });

    const docente = {
        _id: nuevoId(),
        correo_institucional: 'carlos.mendez@unah.edu.hn',
        nombre: 'Dr. Carlos Méndez',
        rol: 'docente',
        'contraseña_hash': await hashTexto('Docente2026'),
        intentos_fallidos: 0,
        bloqueado_hasta: null,
        activo: true,
        fecha_registro: '2026-01-15T00:00:00Z'
    };
    const admin = {
        _id: nuevoId(),
        correo_institucional: 'admin.dvus@unah.edu.hn',
        nombre: 'Administrador DVUS',
        rol: 'administrador',
        'contraseña_hash': await hashTexto('Admin2026'),
        intentos_fallidos: 0,
        bloqueado_hasta: null,
        activo: true,
        fecha_registro: '2026-01-10T00:00:00Z'
    };

    // Historial demo: las dos pruebas de validación del documento + un cuestionario sin finalizar
    const cuestionarios = PRUEBAS_VALIDACION.map((prueba) => {
        const respuestas = preguntas.map((p, i) => ({
            pregunta_codigo: p.codigo,
            texto_pregunta: p.texto_pregunta,
            respuesta: prueba.resp[i] === 's' ? 'sí' : 'no'
        }));
        return {
            _id: nuevoId(),
            usuario_id: docente._id,
            titulo_trabajo: prueba.titulo,
            fecha_respuesta: prueba.fecha,
            fecha_ultima_actividad: prueba.fecha,
            respuestas,
            ...Decision.calcular(respuestas, preguntas, formularios),
            estado: 'finalizado',
            eliminado: false,
            fecha_eliminacion: null
        };
    });

    // Dos cuestionarios sin terminar: uno "en curso" (5 días) y uno "abandonado" (12 días sin actividad)
    const parcial = (titulo, dias, valores) => {
        const resp = preguntas.slice(0, valores.length).map((p, i) => ({
            pregunta_codigo: p.codigo,
            texto_pregunta: p.texto_pregunta,
            respuesta: valores[i]
        }));
        const fecha = new Date(Date.now() - dias * 86400000).toISOString();
        return {
            _id: nuevoId(),
            usuario_id: docente._id,
            titulo_trabajo: titulo,
            fecha_respuesta: fecha,
            fecha_ultima_actividad: fecha,
            respuestas: resp,
            ...Decision.calcular(resp, preguntas, formularios),
            formulario_recomendado: null,
            estado: 'abandonado',
            eliminado: false,
            fecha_eliminacion: null
        };
    };
    cuestionarios.push(parcial('Diagnóstico comunitario en La Paz, Comayagua', 5, ['no', 'no', 'sí', 'sí', 'no', 'no']));
    cuestionarios.push(parcial('Brigada odontológica integral escolar en Tegucigalpa', 12, ['no', 'sí', 'sí']));

    Store.guardar('formularios', formularios);
    Store.guardar('preguntas', preguntas);
    Store.guardar('usuarios', [docente, admin]);
    Store.guardar('cuestionarios_respondidos', cuestionarios);
    localStorage.setItem('dvus_semilla', String(CONFIG.VERSION_SEMILLA));
    console.info('[DVUS] Datos de demostración creados. Ejecute DVUS.reiniciar() para restaurarlos.', ahora);
}

/**
 * Convierte datos guardados con el modelo anterior (puntajes 0–40 por formulario en
 * `logica_decision`) al modelo actual: cada pregunta apoya a UN formulario con UNA respuesta.
 * Se queda con el formulario de mayor puntaje "sí" (o, si no hay, el de mayor "no").
 */
function migrarDatos() {
    const mayor = (tabla = {}) => Object.entries(tabla)
        .reduce((m, [c, v]) => (Number(v) > m.v ? { c, v: Number(v) } : m), { c: null, v: 0 });

    const preguntas = Store.leer('preguntas');
    let cambio = false;
    preguntas.forEach((p) => {
        if (p.formulario_apoyado !== undefined) return;
        cambio = true;
        const si = mayor(p.logica_decision?.si);
        const no = mayor(p.logica_decision?.no);
        if (si.c && si.v >= no.v) { p.formulario_apoyado = si.c; p.respuesta_apoyo = 'sí'; }
        else if (no.c) { p.formulario_apoyado = no.c; p.respuesta_apoyo = 'no'; }
        else { p.formulario_apoyado = null; p.respuesta_apoyo = 'sí'; p.activo = false; }
        delete p.logica_decision;
    });
    if (cambio) Store.guardar('preguntas', preguntas);

    // Borrador de formulario con el formato anterior (una pregunta por paso y puntajes)
    try {
        const b = JSON.parse(localStorage.getItem('dvus_formulario_borrador'));
        if (b && b.preguntas?.some((q) => q.logica_decision)) {
            b.preguntas = b.preguntas.map((q) => ({ texto_pregunta: q.texto_pregunta || '', respuesta_apoyo: 'sí' }));
            b.paso = b.paso === 0 ? 0 : b.paso >= 6 ? 2 : 1;
            b.paso_max = b.paso_max === 0 ? 0 : b.paso_max >= 6 ? 2 : 1;
            localStorage.setItem('dvus_formulario_borrador', JSON.stringify(b));
        }
    } catch { /* borrador ilegible: se ignora */ }
}

/* =====================================================================
   REGLAS DEL BANCO DE PREGUNTAS (las usan Api y las vistas)
   - Cada pregunta apoya a un solo formulario (`formulario_apoyado`) con una
     sola respuesta (`respuesta_apoyo`: "sí" | "no").
   - Cada formulario activo debe tener entre MIN (5) y MAX (10) preguntas activas.
   ===================================================================== */
const Reglas = {
    /** Preguntas activas por formulario. */
    conteo(preguntas) {
        const n = {};
        preguntas.forEach((p) => {
            if (p.activo && p.formulario_apoyado) n[p.formulario_apoyado] = (n[p.formulario_apoyado] || 0) + 1;
        });
        return n;
    },

    /** Peso de cada pregunta de un formulario con n preguntas activas. */
    peso(n) {
        return n ? redondear(100 / n) : 0;
    },

    /**
     * Valida un cambio en el banco comparando antes/después.
     * Bloquea solo lo que EMPEORA: pasar de 10, bajar de 5 o asignar preguntas activas a un
     * formulario inactivo. Devuelve el mensaje de error o null si el cambio es válido.
     */
    validarCambio(antes, despues, formularios) {
        const { MIN_PREGUNTAS_FORMULARIO: MIN, MAX_PREGUNTAS_FORMULARIO: MAX } = CONFIG;
        if (despues.some((p) => p.activo && !p.formulario_apoyado)) {
            return 'Elija el formulario que apoya la pregunta.';
        }
        const a = this.conteo(antes);
        const d = this.conteo(despues);
        const codigos = new Set([...Object.keys(a), ...Object.keys(d)]);
        for (const c of codigos) {
            const na = a[c] || 0;
            const nd = d[c] || 0;
            if (na === nd) continue;
            const f = formularios.find((x) => x.codigo === c);
            if (nd > na && f && !f.activo) {
                return `El formulario F-${c} está inactivo. Actívelo antes de asignarle preguntas activas.`;
            }
            if (!f || !f.activo) continue;
            if (nd > MAX && nd > na) {
                return `F-${c} llegaría a ${nd} preguntas activas y el máximo por formulario es ${MAX}. Desactive o mueva otra pregunta de F-${c} primero.`;
            }
            if (nd < MIN && nd < na) {
                return `F-${c} quedaría con ${nd} preguntas activas y el mínimo por formulario es ${MIN}. Agregue o active otra pregunta para F-${c} primero.`;
            }
        }
        return null;
    }
};

class ApiError extends Error {
    constructor(codigo, mensaje, extra = {}) {
        super(mensaje);
        this.codigo = codigo;
        Object.assign(this, extra);
    }
}

/* Cada método simula un endpoint REST. Al integrar el backend:
   reemplazar el cuerpo por fetch('/api/...') manteniendo la firma. */
const Api = {
    latencia: 220,

    /* ---------- Usuarios / autenticación ---------- */
    /*
     * Seguridad del inicio de sesión: cualquier fallo (correo inexistente,
     * contraseña incorrecta o cuenta de otro rol) responde con el MISMO
     * mensaje, cuenta como intento fallido y bloquea igual. Así no se puede
     * averiguar qué correos existen ni qué rol tiene una cuenta.
     * Los intentos de correos no registrados se llevan aparte
     * (en el backend: limitador por correo/IP, p. ej. en memoria o Redis).
     */
    async login(correo, contrasena, rolEsperado) {
        await esperar(this.latencia);
        const correoN = correo.trim().toLowerCase();
        const usuarios = Store.leer('usuarios');
        const anonimos = Store.leer('intentos_login');
        const u = usuarios.find((x) => x.correo_institucional === correoN);

        // Registro de intentos: el del usuario si existe; si no, uno anónimo por correo
        let reg = u;
        if (!reg) {
            reg = anonimos.find((x) => x.correo === correoN);
            if (!reg) {
                reg = { correo: correoN, intentos_fallidos: 0, bloqueado_hasta: null };
                anonimos.push(reg);
            }
        }
        const guardar = () => {
            if (u) Store.guardar('usuarios', usuarios);
            else Store.guardar('intentos_login', anonimos);
        };

        if (reg.bloqueado_hasta && new Date(reg.bloqueado_hasta) > new Date()) {
            throw new ApiError('BLOQUEADO', 'Demasiados intentos, debe esperar 2 minutos para volver a intentar.', { hasta: reg.bloqueado_hasta });
        }
        if (reg.bloqueado_hasta) { // el bloqueo ya venció
            reg.intentos_fallidos = 0;
            reg.bloqueado_hasta = null;
        }

        const hash = await hashTexto(contrasena);
        const valido = !!u && u['contraseña_hash'] === hash && (!rolEsperado || u.rol === rolEsperado);

        if (!valido) {
            reg.intentos_fallidos += 1;
            if (reg.intentos_fallidos >= CONFIG.MAX_INTENTOS) {
                reg.bloqueado_hasta = new Date(Date.now() + CONFIG.BLOQUEO_MS).toISOString();
                guardar();
                throw new ApiError('BLOQUEADO', 'Demasiados intentos, debe esperar 2 minutos para volver a intentar.', { hasta: reg.bloqueado_hasta });
            }
            guardar();
            throw new ApiError('CREDENCIALES', 'Credenciales incorrectas. Verifique su correo, su contraseña y el tipo de acceso seleccionado.', { restantes: CONFIG.MAX_INTENTOS - reg.intentos_fallidos });
        }

        // Solo quien ya demostró tener la contraseña y el rol correctos ve este aviso
        if (!u.activo) {
            throw new ApiError('INACTIVO', 'Su cuenta está deshabilitada. Contacte al administrador de la DVUS.');
        }
        u.intentos_fallidos = 0;
        u.bloqueado_hasta = null;
        Store.guardar('usuarios', usuarios);
        return this._publico(u);
    },

    async registrar({ nombre, correo, contrasena }) {
        await esperar(this.latencia);
        const usuarios = Store.leer('usuarios');
        const correoN = correo.trim().toLowerCase();
        if (usuarios.some((u) => u.correo_institucional === correoN)) {
            throw new ApiError('DUPLICADO', 'Ya existe una cuenta con este correo institucional. Inicie sesión o use otro correo.');
        }
        const nuevo = {
            _id: nuevoId(),
            correo_institucional: correoN,
            nombre: nombre.trim(),
            rol: 'docente',
            'contraseña_hash': await hashTexto(contrasena),
            intentos_fallidos: 0,
            bloqueado_hasta: null,
            activo: true,
            fecha_registro: new Date().toISOString()
        };
        usuarios.push(nuevo);
        Store.guardar('usuarios', usuarios);
        return this._publico(nuevo);
    },

    async usuario(id) {
        const u = Store.leer('usuarios').find((x) => x._id === id);
        return u ? this._publico(u) : null;
    },

    async usuarios() {
        return Store.leer('usuarios').map((u) => this._publico(u));
    },

    async actualizarUsuario(id, cambios) {
        const usuarios = Store.leer('usuarios');
        const u = usuarios.find((x) => x._id === id);
        if (!u) throw new ApiError('NO_EXISTE', 'El usuario no existe.');
        Object.assign(u, cambios);
        Store.guardar('usuarios', usuarios);
        return this._publico(u);
    },

    _publico(u) {
        const { ['contraseña_hash']: _omitido, ...resto } = u;
        return resto;
    },

    /* ---------- Formularios ---------- */
    /** Formularios vigentes. `incluirEliminados` sirve para mostrar nombres en resultados históricos. */
    async formularios({ incluirEliminados = false } = {}) {
        return Store.leer('formularios')
            .filter((f) => incluirEliminados || !f.eliminado)
            .sort((a, b) => a.codigo.localeCompare(b.codigo));
    },

    /**
     * Elimina un formulario y TODAS las preguntas que lo apoyan (activas o no).
     * El formulario se conserva con `eliminado: true` para que los cuestionarios ya
     * finalizados sigan mostrando su nombre; su código no se vuelve a usar.
     */
    async eliminarFormulario(codigo) {
        await esperar(this.latencia);
        const formularios = Store.leer('formularios');
        const f = formularios.find((x) => x.codigo === codigo && !x.eliminado);
        if (!f) throw new ApiError('NO_EXISTE', 'El formulario ya no existe.');
        const otrosActivos = formularios.filter((x) => x.activo && !x.eliminado && x.codigo !== codigo).length;
        if (!otrosActivos) throw new ApiError('ULTIMO', 'Debe quedar al menos un formulario disponible para recomendar.');

        const preguntas = Store.leer('preguntas');
        const quedan = preguntas.filter((p) => p.formulario_apoyado !== codigo);
        Object.assign(f, { activo: false, eliminado: true, fecha_eliminacion: new Date().toISOString() });
        Store.guardar('preguntas', quedan);
        Store.guardar('formularios', formularios);
        return { preguntasEliminadas: preguntas.length - quedan.length };
    },

    async actualizarFormulario(codigo, cambios) {
        const lista = Store.leer('formularios');
        const f = lista.find((x) => x.codigo === codigo);
        if (!f) throw new ApiError('NO_EXISTE', 'El formulario no existe.');
        Object.assign(f, cambios);
        Store.guardar('formularios', lista);
        return f;
    },

    async siguienteCodigoFormulario() {
        const max = Store.leer('formularios').reduce((m, f) => Math.max(m, Number(f.codigo) || 0), 0);
        return String(max + 1).padStart(3, '0');
    },

    /* ---------- Borrador de formulario nuevo (solo puede existir uno) ----------
       El formulario no existe para el resto del sistema (landing, docentes, cálculo)
       hasta que tiene entre 5 y 10 preguntas y se crea con crearFormulario(). */
    async borradorFormulario() {
        try { return JSON.parse(localStorage.getItem('dvus_formulario_borrador')); }
        catch { return null; }
    },

    async guardarBorradorFormulario(borrador) {
        localStorage.setItem('dvus_formulario_borrador', JSON.stringify({ ...borrador, fecha_modificacion: new Date().toISOString() }));
    },

    async descartarBorradorFormulario() {
        localStorage.removeItem('dvus_formulario_borrador');
    },

    /** Crea el formulario y sus preguntas (5 a 10) en una sola operación y elimina el borrador. */
    async crearFormulario(borrador) {
        await esperar(this.latencia);
        const formularios = Store.leer('formularios');
        const { MIN_PREGUNTAS_FORMULARIO: MIN, MAX_PREGUNTAS_FORMULARIO: MAX } = CONFIG;
        if (!/^\d{3}$/.test(borrador.codigo)) throw new ApiError('CODIGO', 'El código debe tener 3 dígitos, por ejemplo 005.');
        const mismoCodigo = formularios.find((f) => f.codigo === borrador.codigo);
        if (mismoCodigo) {
            throw new ApiError('DUPLICADO', mismoCodigo.eliminado
                ? `El código ${borrador.codigo} perteneció a un formulario eliminado y no se puede reutilizar.`
                : `Ya existe un formulario con el código ${borrador.codigo}.`);
        }
        const n = borrador.preguntas?.length || 0;
        if (n < MIN || n > MAX) {
            throw new ApiError('INCOMPLETO', `El formulario necesita entre ${MIN} y ${MAX} preguntas (tiene ${n}).`);
        }
        const ahora = new Date().toISOString();
        formularios.push({
            _id: nuevoId(),
            codigo: borrador.codigo,
            nombre: borrador.nombre.trim(),
            descripcion: borrador.descripcion.trim(),
            activo: true
        });

        const preguntas = Store.leer('preguntas');
        let numero = preguntas.reduce((m, p) => Math.max(m, Number(p.codigo.replace(/\D/g, '')) || 0), 0);
        let orden = preguntas.reduce((m, p) => Math.max(m, Number(p.orden) || 0), 0);
        borrador.preguntas.forEach((q) => {
            preguntas.push({
                _id: nuevoId(),
                codigo: 'P' + String(++numero).padStart(3, '0'),
                texto_pregunta: q.texto_pregunta.trim().replace(/\s+/g, ' '),
                orden: ++orden,
                formulario_apoyado: borrador.codigo, // al crearlo, todas apoyan al formulario nuevo
                respuesta_apoyo: q.respuesta_apoyo === 'no' ? 'no' : 'sí',
                activo: true,
                desactivada_por_formulario: null,
                fecha_creacion: ahora,
                fecha_modificacion: ahora
            });
        });

        Store.guardar('formularios', formularios);
        Store.guardar('preguntas', preguntas);
        localStorage.removeItem('dvus_formulario_borrador');
        return formularios.find((f) => f.codigo === borrador.codigo);
    },

    /* ---------- Preguntas ---------- */
    async preguntas() {
        return Store.leer('preguntas').sort((a, b) => a.orden - b.orden || a.codigo.localeCompare(b.codigo));
    },

    async preguntasActivas() {
        return (await this.preguntas()).filter((p) => p.activo);
    },

    async pregunta(id) {
        return Store.leer('preguntas').find((p) => p._id === id) || null;
    },

    async siguienteCodigo() {
        // "Agregar la pregunta a la BD al id contador = max()+1" (DFD Banco de preguntas)
        const max = Store.leer('preguntas').reduce((m, p) => Math.max(m, Number(p.codigo.replace(/\D/g, '')) || 0), 0);
        return 'P' + String(max + 1).padStart(3, '0');
    },

    async guardarPregunta(datos) {
        await esperar(this.latencia);
        const lista = Store.leer('preguntas');
        const ahora = new Date().toISOString();
        // Mínimo 5 / máximo 10 preguntas activas por formulario (solo se bloquea lo que empeora)
        const despues = datos._id ? lista.map((p) => (p._id === datos._id ? { ...p, ...datos } : p)) : [...lista, datos];
        const error = Reglas.validarCambio(lista, despues, Store.leer('formularios'));
        if (error) throw new ApiError('RANGO', error);
        // Una pregunta activada a mano deja de depender de la reactivación de su formulario
        if (datos.activo || !datos._id) datos = { ...datos, desactivada_por_formulario: null };
        if (datos._id) {
            const p = lista.find((x) => x._id === datos._id);
            if (!p) throw new ApiError('NO_EXISTE', 'La pregunta ya no existe en el banco.');
            Object.assign(p, datos, { fecha_modificacion: ahora });
            Store.guardar('preguntas', lista);
            return p;
        }
        const nueva = {
            ...datos,
            _id: nuevoId(),
            codigo: await this.siguienteCodigo(),
            fecha_creacion: ahora,
            fecha_modificacion: ahora
        };
        lista.push(nueva);
        Store.guardar('preguntas', lista);
        return nueva;
    },

    async eliminarPregunta(id) {
        await esperar(this.latencia);
        const lista = Store.leer('preguntas');
        const despues = lista.filter((p) => p._id !== id);
        const error = Reglas.validarCambio(lista, despues, Store.leer('formularios'));
        if (error) throw new ApiError('RANGO', error);
        Store.guardar('preguntas', despues);
    },

    /**
     * Desactiva varias preguntas a la vez al desactivar un formulario y las
     * marca con el código de ese formulario para poder reactivarlas después.
     */
    async desactivarPreguntas(ids, codigoFormulario) {
        const lista = Store.leer('preguntas');
        const ahora = new Date().toISOString();
        const conjunto = new Set(ids);
        lista.forEach((p) => {
            if (conjunto.has(p._id) && p.activo) {
                p.activo = false;
                p.desactivada_por_formulario = codigoFormulario;
                p.fecha_modificacion = ahora;
            }
        });
        Store.guardar('preguntas', lista);
    },

    /** Preguntas que se desactivaron junto con el formulario indicado. */
    async preguntasDesactivadasPor(codigoFormulario) {
        return (await this.preguntas()).filter((p) => !p.activo && p.desactivada_por_formulario === codigoFormulario);
    },

    /**
     * Reactiva las preguntas indicadas y quita la marca de todas las que el
     * formulario había desactivado (las que no caben quedan como inactivas normales).
     */
    async reactivarPreguntas(ids, codigoFormulario) {
        const lista = Store.leer('preguntas');
        const activasDelFormulario = Reglas.conteo(lista)[codigoFormulario] || 0;
        if (activasDelFormulario + ids.length > CONFIG.MAX_PREGUNTAS_FORMULARIO) {
            throw new ApiError('RANGO', `F-${codigoFormulario} puede tener como máximo ${CONFIG.MAX_PREGUNTAS_FORMULARIO} preguntas activas.`);
        }
        const ahora = new Date().toISOString();
        const conjunto = new Set(ids);
        lista.forEach((p) => {
            if (p.desactivada_por_formulario !== codigoFormulario) return;
            p.desactivada_por_formulario = null;
            if (conjunto.has(p._id)) {
                p.activo = true;
                p.fecha_modificacion = ahora;
            }
        });
        Store.guardar('preguntas', lista);
    },

    /* ---------- Cuestionarios respondidos ---------- */
    /* Los cuestionarios eliminados por el docente no se borran de la base:
       quedan con `eliminado: true` (y estado "abandonado") para poder medir la
       tasa de abandono. Todas las lecturas del docente los excluyen. */
    async cuestionariosDe(usuarioId) {
        return Store.leer('cuestionarios_respondidos')
            .filter((c) => c.usuario_id === usuarioId && !c.eliminado)
            .sort((a, b) => new Date(b.fecha_respuesta) - new Date(a.fecha_respuesta));
    },

    async cuestionario(id) {
        return Store.leer('cuestionarios_respondidos').find((c) => c._id === id && !c.eliminado) || null;
    },

    /** Todos los cuestionarios (incluidos los descartados), para el administrador. */
    async todosLosCuestionarios() {
        return Store.leer('cuestionarios_respondidos')
            .sort((a, b) => new Date(b.fecha_respuesta) - new Date(a.fecha_respuesta));
    },

    /** Oculta (eliminación lógica) un cuestionario sin finalizar del propio docente. */
    async eliminarCuestionario(id, usuarioId) {
        await esperar(this.latencia);
        const lista = Store.leer('cuestionarios_respondidos');
        const c = lista.find((x) => x._id === id && !x.eliminado);
        if (!c || c.usuario_id !== usuarioId) throw new ApiError('NO_EXISTE', 'El cuestionario ya no existe.');
        if (c.estado !== 'abandonado') throw new ApiError('FINALIZADO', 'Solo se pueden eliminar cuestionarios sin finalizar.');
        c.eliminado = true;
        c.fecha_eliminacion = new Date().toISOString();
        Store.guardar('cuestionarios_respondidos', lista);
    },

    async guardarCuestionario(doc) {
        const lista = Store.leer('cuestionarios_respondidos');
        const i = lista.findIndex((c) => c._id === doc._id);
        if (i >= 0) lista[i] = doc; else lista.push(doc);
        Store.guardar('cuestionarios_respondidos', lista);
        return doc;
    }
};

/* =====================================================================
   4. LÓGICA DE DECISIÓN
   ---------------------------------------------------------------------
   Basada en el documento de análisis (DFD "Responder Cuestionario" y
   Anexos), con el modelo acordado con el equipo:
   - Cada pregunta apoya a UN formulario (`formulario_apoyado`) cuando el
     docente da UNA respuesta (`respuesta_apoyo`: "sí" o "no").
   - Cada formulario se mide sobre 100 %: cada pregunta que lo apoya vale
     100 % / n, donde n = sus preguntas activas (5 → 20 % cada una, como en
     el Anexo; 10 → 10 %).
   - puntaje_acumulado[f] = cuántas respuestas apoyaron a f;
     porcentaje[f] = puntaje_acumulado[f] / n × 100.
   Se recomienda el formulario con mayor porcentaje; si varios empatan
   en el primer lugar se informa el empate (caso de la Prueba 2, que la
   DVUS resolvió con el formulario 021 que agrupa 001, 002 y 003). Si
   ningún formulario suma puntos, "el formulario no está dentro de las
   opciones a decidir".
   ===================================================================== */
const Decision = {
    clave(respuesta) {
        return respuesta === 'sí' || respuesta === 'si' ? 'si' : 'no';
    },

    calcular(respuestas, preguntas, formularios) {
        const codigos = formularios.filter((f) => f.activo !== false).map((f) => f.codigo);
        const puntaje_acumulado = {};
        const total = {};
        codigos.forEach((c) => { puntaje_acumulado[c] = 0; total[c] = 0; });

        // n de cada formulario = sus preguntas activas
        preguntas.forEach((p) => {
            if (p.activo !== false && p.formulario_apoyado in total) total[p.formulario_apoyado]++;
        });

        // Cada respuesta que coincide con la respuesta de apoyo suma 1 a su formulario
        const porCodigo = new Map(preguntas.map((p) => [p.codigo, p]));
        respuestas.forEach((r) => {
            const p = porCodigo.get(r.pregunta_codigo);
            if (!p || !(p.formulario_apoyado in puntaje_acumulado)) return;
            if (this.clave(r.respuesta) === this.clave(p.respuesta_apoyo)) puntaje_acumulado[p.formulario_apoyado]++;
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
    },

    /** Interpreta el campo formulario_recomendado de un cuestionario. */
    resultado(c) {
        const codigos = c.formulario_recomendado ? c.formulario_recomendado.split(',') : [];
        const pct = codigos.length ? c.porcentaje_por_formulario[codigos[0]] : 0;
        return {
            codigos,
            principal: codigos[0] || null,
            empate: codigos.length > 1,
            sinResultado: codigos.length === 0,
            pct
        };
    },

    textoEmpate(codigos, pct) {
        const lista = listaY(codigos.map((c) => 'F-' + c));
        let txt = `Se obtuvo un empate de ${fmtPct(pct)} entre ${lista}. Sus respuestas comparten características de estos formularios.`;
        if (codigos.every((c) => ['001', '002', '003'].includes(c))) {
            txt += ' La DVUS puede aceptar el formulario 021, que agrupa los formularios 001, 002 y 003 para estos casos.';
        }
        return txt + ' Confirme con la DVUS antes de registrar su actividad.';
    },

    /** Fecha de la última respuesta registrada (registros antiguos: fecha_respuesta). */
    actividad(c) {
        return c.fecha_ultima_actividad || c.fecha_respuesta;
    },

    /**
     * Categoría de un cuestionario para estadísticas (no se guarda; se calcula):
     *  - finalizado: respondió todas las preguntas
     *  - descartado: el docente lo eliminó (eliminado: true)
     *  - abandonado: sin terminar y CONFIG.DIAS_ABANDONO días o más sin actividad
     *  - en_curso:   sin terminar con actividad reciente (todavía puede terminarlo)
     * En la base, los tres últimos siguen con estado "abandonado" como dice el documento.
     */
    categoria(c, ahora = Date.now()) {
        if (c.estado === 'finalizado') return 'finalizado';
        if (c.eliminado) return 'descartado';
        const dias = (ahora - new Date(this.actividad(c))) / 86400000;
        return dias >= CONFIG.DIAS_ABANDONO ? 'abandonado' : 'en_curso';
    },

    /**
     * Tasa de abandono = (abandonados + descartados) / (finalizados + abandonados + descartados).
     * Los "en curso" no entran en el cálculo porque aún no se sabe si se terminarán.
     */
    estadisticas(cuestionarios) {
        const ahora = Date.now();
        const n = { finalizado: 0, en_curso: 0, abandonado: 0, descartado: 0 };
        cuestionarios.forEach((c) => { n[this.categoria(c, ahora)]++; });
        const base = n.finalizado + n.abandonado + n.descartado;
        return { ...n, tasa: base ? Math.round(((n.abandonado + n.descartado) / base) * 100) : 0 };
    }
};

/* =====================================================================
   5. COMPONENTES GLOBALES
   ===================================================================== */
function toast(mensaje, tipo = 'success') {
    const iconos = { success: 'fa-circle-check', error: 'fa-circle-exclamation', info: 'fa-circle-info' };
    // Un aviso idéntico que ya está en pantalla se reinicia en vez de apilarse
    const repetido = $$('#toast-stack .toast:not(.is-leaving)').find((t) => t.dataset.msg === mensaje);
    if (repetido) {
        clearTimeout(Number(repetido.dataset.timer));
        repetido.animate([{ transform: 'scale(1.03)' }, { transform: 'none' }], { duration: 200 });
        repetido.dataset.timer = String(setTimeout(() => {
            repetido.classList.add('is-leaving');
            repetido.addEventListener('animationend', () => repetido.remove(), { once: true });
        }, 3400));
        return;
    }
    const el = document.createElement('div');
    el.dataset.msg = mensaje;
    el.className = `toast ${tipo === 'success' ? '' : 'is-' + tipo}`;
    el.setAttribute('role', 'status');
    el.innerHTML = `<i class="fa-solid ${iconos[tipo] || iconos.info}"></i><span>${esc(mensaje)}</span>`;
    $('#toast-stack').appendChild(el);
    el.dataset.timer = String(setTimeout(() => {
        el.classList.add('is-leaving');
        el.addEventListener('animationend', () => el.remove(), { once: true });
    }, 3400));
}

const Modal = {
    resolver: null,
    ultimoFoco: null,

    /**
     * Abre el diálogo. Devuelve una promesa que se resuelve con true/false
     * (o con el resultado de `alConfirmar` si se proporciona).
     * `extra` agrega un tercer botón de acción destructiva a la izquierda;
     * si se presiona, la promesa se resuelve con 'extra'.
     */
    abrir({ titulo, texto = '', html = '', icono = '', peligro = false, confirmar = 'Confirmar', cancelar = 'Cancelar', extra = '', alConfirmar = null }) {
        this.ultimoFoco = document.activeElement;
        $('#modal-title').textContent = titulo;
        $('#modal-text').textContent = texto;
        $('#modal-body').innerHTML = html;
        const ic = $('#modal-icon');
        ic.innerHTML = icono ? `<i class="${icono}"></i>` : '';
        ic.classList.toggle('is-danger', peligro);
        const btnOk = $('#modal-confirm');
        btnOk.textContent = confirmar;
        btnOk.className = peligro ? 'btn-danger' : 'btn-start';
        $('#modal-cancel').textContent = cancelar;
        $('#modal-cancel').classList.toggle('hide', !cancelar);
        const btnExtra = $('#modal-extra');
        btnExtra.innerHTML = extra ? `<i class="fa-regular fa-trash-can"></i> ${esc(extra)}` : '';
        btnExtra.classList.toggle('hide', !extra);
        $('#modal .modal').classList.toggle('has-extra', !!extra);
        $('#modal').classList.remove('hide');
        $('#modal').setAttribute('aria-hidden', 'false');
        setTimeout(() => ($('#modal-body input, #modal-body textarea') || btnOk).focus(), 30);

        return new Promise((resolve) => {
            this.resolver = async (ok) => {
                if (ok && alConfirmar) {
                    const res = await alConfirmar();
                    if (res === false) return; // validación fallida: mantener abierto
                    this.cerrar();
                    resolve(res ?? true);
                    return;
                }
                this.cerrar();
                resolve(ok);
            };
            this.resolver.resolveExtra = () => resolve('extra');
        });
    },

    cerrar() {
        $('#modal').classList.add('hide');
        $('#modal').setAttribute('aria-hidden', 'true');
        this.resolver = null;
        this.ultimoFoco?.focus?.();
    },

    init() {
        $('#modal-confirm').addEventListener('click', () => this.resolver?.(true));
        $('#modal-cancel').addEventListener('click', () => this.resolver?.(false));
        $('#modal-extra').addEventListener('click', () => {
            const resolver = this.resolver;
            if (!resolver) return;
            this.resolver = null;
            this.cerrar();
            resolver.resolveExtra?.();
        });
        $('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') this.resolver?.(false); });
        document.addEventListener('keydown', (e) => {
            if ($('#modal').classList.contains('hide')) return;
            if (e.key === 'Escape') this.resolver?.(false);
            if (e.key === 'Tab') {
                const focos = $$('#modal button:not(.hide), #modal input, #modal textarea').filter((x) => x.offsetParent);
                if (!focos.length) return;
                const primero = focos[0]; const ultimo = focos[focos.length - 1];
                if (e.shiftKey && document.activeElement === primero) { e.preventDefault(); ultimo.focus(); }
                else if (!e.shiftKey && document.activeElement === ultimo) { e.preventDefault(); primero.focus(); }
            }
        });
    }
};

/** Botón con estado de carga. */
async function conCarga(btn, fn) {
    btn.classList.add('is-loading');
    btn.disabled = true;
    try { return await fn(); }
    finally { btn.classList.remove('is-loading'); btn.disabled = false; }
}

/** Paginador reutilizable. */
function renderPaginador(contenedor, { pagina, total, porPagina, etiqueta, alCambiar }) {
    const paginas = Math.max(1, Math.ceil(total / porPagina));
    if (total === 0) { contenedor.innerHTML = ''; return; }
    const desde = (pagina - 1) * porPagina + 1;
    const hasta = Math.min(total, pagina * porPagina);
    let botones = `<button type="button" data-p="${pagina - 1}" ${pagina === 1 ? 'disabled' : ''} aria-label="Página anterior"><i class="fa-solid fa-chevron-left"></i></button>`;
    for (let i = 1; i <= paginas; i++) {
        botones += `<button type="button" data-p="${i}" class="${i === pagina ? 'is-current' : ''}" ${i === pagina ? 'aria-current="page"' : ''}>${i}</button>`;
    }
    botones += `<button type="button" data-p="${pagina + 1}" ${pagina === paginas ? 'disabled' : ''} aria-label="Página siguiente"><i class="fa-solid fa-chevron-right"></i></button>`;
    contenedor.innerHTML = `<span>Mostrando ${desde}-${hasta} de ${total} ${etiqueta}</span><div class="pager">${botones}</div>`;
    $$('button', contenedor).forEach((b) => b.addEventListener('click', () => alCambiar(Number(b.dataset.p))));
}

/** Filas de barras comparativas (resultado y detalle). */
function renderBarras(contenedor, cuestionario, formularios, { conDescripcion = true } = {}) {
    const res = Decision.resultado(cuestionario);
    const pcts = cuestionario.porcentaje_por_formulario;
    contenedor.innerHTML = formularios
        .filter((f) => pcts[f.codigo] !== undefined)
        .map((f) => `
            <div class="bar-row ${res.codigos.includes(f.codigo) ? 'is-win' : ''}">
                <div class="bar-label">
                    <strong>F-${esc(f.codigo)}</strong>
                    ${conDescripcion ? `<span>${esc(f.nombre)}</span>` : ''}
                </div>
                <div class="bar-track"><div class="bar-fill" data-v="${pcts[f.codigo]}"></div></div>
                <span class="bar-pct" data-v="${pcts[f.codigo]}">0%</span>
            </div>`).join('');

    requestAnimationFrame(() => requestAnimationFrame(() => {
        $$('.bar-fill', contenedor).forEach((el, i) => {
            el.style.transitionDelay = `${i * 90}ms`;
            el.style.width = `${el.dataset.v}%`;
        });
        $$('.bar-pct', contenedor).forEach((el, i) => setTimeout(() => contarHasta(el, Number(el.dataset.v)), i * 90));
    }));
}

/* =====================================================================
   6. SESIÓN Y ROUTER
   ===================================================================== */
const Sesion = {
    usuario: null,

    async cargar() {
        const id = sessionStorage.getItem('dvus_sesion');
        this.usuario = id ? await Api.usuario(id) : null;
        if (this.usuario && !this.usuario.activo) this.cerrar();
        return this.usuario;
    },

    iniciar(usuario) {
        this.usuario = usuario;
        sessionStorage.setItem('dvus_sesion', usuario._id);
    },

    cerrar() {
        this.usuario = null;
        sessionStorage.removeItem('dvus_sesion');
    }
};

const Router = {
    rutas: [],

    agregar(patron, manejador, opciones = {}) {
        this.rutas.push({ patron, manejador, ...opciones });
    },

    ir(hash) {
        if (location.hash === hash) this.resolver();
        else location.hash = hash;
    },

    async resolver() {
        const ruta = location.hash.replace(/^#/, '') || '/';
        for (const r of this.rutas) {
            const m = ruta.match(r.patron);
            if (!m) continue;
            if (r.rol) {
                const u = await Sesion.cargar();
                if (!u) return this.ir(r.rol === 'docente' ? '#/login/docente' : '#/login/administrador');
                if (u.rol !== r.rol) return this.ir(u.rol === 'docente' ? '#/docente/inicio' : '#/admin/preguntas');
            }
            cerrarSidebar();
            await r.manejador(...m.slice(1));
            return;
        }
        this.ir('#/');
    }
};

/** Muestra una vista de primer nivel (landing, roles, login, etc.). */
function mostrarVista(id) {
    $$('.view').forEach((v) => v.classList.toggle('hide', v.id !== id));
    window.scrollTo({ top: 0 });
}

/** Muestra una sub-vista dentro de un panel (docente o admin). */
function mostrarPanel(vistaId, panelId) {
    const vista = $('#' + vistaId);
    $$('.panel-view', vista).forEach((p) => {
        const visible = p.id === panelId;
        if (visible && p.classList.contains('hide')) {
            p.style.animation = 'none';
            void p.offsetWidth; // reinicia la animación de entrada
            p.style.animation = '';
        }
        p.classList.toggle('hide', !visible);
    });
}

function marcarNav(vistaId, clave) {
    $$(`#${vistaId} .nav-item[data-nav]`).forEach((a) => {
        const activo = a.dataset.nav === clave;
        a.classList.toggle('active', activo);
        if (activo) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
}

function pintarUsuario(vistaId) {
    const u = Sesion.usuario;
    $$(`#${vistaId} [data-user="nombre"]`).forEach((el) => (el.textContent = u.nombre));
    $$(`#${vistaId} [data-user="iniciales"]`).forEach((el) => (el.textContent = iniciales(u.nombre)));
}

function cerrarSidebar() {
    $$('.sidebar').forEach((s) => s.classList.remove('is-open'));
}

/* =====================================================================
   7a. LANDING
   ===================================================================== */
async function vistaLanding() {
    mostrarVista('view-landing');
    const formularios = (await Api.formularios()).filter((f) => f.activo);
    $('#lp-forms').innerHTML = formularios.map((f) => `
        <article class="lp-form-card">
            <div class="lp-form-top">
                <span class="code-badge">DVUS-${esc(f.codigo)}</span>
                <i class="fa-regular fa-file-lines"></i>
            </div>
            <h3>${esc(f.nombre)}</h3>
            <p>${esc(f.descripcion)}</p>
        </article>`).join('');
}

function initLanding() {
    document.addEventListener('click', (e) => {
        const b = e.target.closest('[data-scroll]');
        if (!b) return;
        const destino = document.getElementById(b.dataset.scroll);
        if (!destino) return;
        const offset = $('.lp-nav').offsetHeight;
        window.scrollTo({ top: destino.getBoundingClientRect().top + window.scrollY - offset + 1, behavior: 'smooth' });
    });

    // Resalta el enlace de la sección visible
    const secciones = ['lp-hero', 'lp-como', 'lp-beneficios'].map((id) => document.getElementById(id));
    const obs = new IntersectionObserver((entradas) => {
        entradas.forEach((en) => {
            if (!en.isIntersecting) return;
            $$('.lp-link').forEach((l) => l.classList.toggle('active', l.dataset.scroll === en.target.id));
        });
    }, { rootMargin: '-45% 0px -50% 0px' });
    secciones.forEach((s) => s && obs.observe(s));
}

/* =====================================================================
   7b. AUTENTICACIÓN
   ===================================================================== */
const Auth = {
    rol: 'docente',
    temporizador: null,

    alerta(contenedor, tipo, mensaje, icono) {
        const iconos = { error: 'fa-triangle-exclamation', success: 'fa-circle-check', info: 'fa-circle-info' };
        contenedor.innerHTML = `<div class="alert alert-${tipo}" role="alert"><i class="fa-solid ${icono || iconos[tipo]}"></i><span>${mensaje}</span></div>`;
    },

    /* Vibración de error: animación de un solo uso (Web Animations API).
       No deja clases en el formulario, así no se repite al volver a la vista. */
    sacudir(form) {
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        form.getAnimations?.().forEach((a) => { if (a.id === 'sacudir') a.cancel(); });
        const anim = form.animate([
            { transform: 'translateX(0)' },
            { transform: 'translateX(-7px)' },
            { transform: 'translateX(7px)' },
            { transform: 'translateX(-6px)' },
            { transform: 'translateX(5px)' },
            { transform: 'translateX(-3px)' },
            { transform: 'translateX(0)' }
        ], { duration: 420, easing: 'ease-in-out' });
        anim.id = 'sacudir';
    },

    /** Deja el formulario como nuevo al entrar a la vista. */
    reiniciarFormulario(form, alertas) {
        form.getAnimations?.().forEach((a) => { if (a.id === 'sacudir') a.cancel(); });
        $$('input', form).forEach((i) => i.classList.remove('is-invalid'));
        alertas.innerHTML = '';
    },

    async vistaLogin(rol) {
        const u = await Sesion.cargar();
        if (u) return Router.ir(u.rol === 'docente' ? '#/docente/inicio' : '#/admin/preguntas');
        this.rol = rol === 'administrador' ? 'administrador' : 'docente';
        mostrarVista('view-login');
        $('#login-role-badge').textContent = this.rol === 'docente' ? 'Acceso Docente' : 'Acceso Administrador';
        $('#login-register-link').classList.toggle('hide', this.rol !== 'docente');
        this.reiniciarFormulario($('#login-form'), $('#login-alerts'));
        $('#login-password').value = '';
        this.limpiarBloqueo();
        setTimeout(() => $('#login-email').focus(), 50);
    },

    async vistaRegistro() {
        const u = await Sesion.cargar();
        if (u) return Router.ir(u.rol === 'docente' ? '#/docente/inicio' : '#/admin/preguntas');
        mostrarVista('view-registro');
        this.reiniciarFormulario($('#registro-form'), $('#registro-alerts'));
        setTimeout(() => $('#reg-nombre').focus(), 50);
    },

    limpiarBloqueo() {
        clearInterval(this.temporizador);
        const btn = $('#login-submit');
        btn.disabled = false;
        btn.textContent = 'Iniciar sesión';
    },

    mostrarBloqueo(hasta) {
        const btn = $('#login-submit');
        const actualizar = () => {
            const restante = Math.max(0, new Date(hasta) - Date.now());
            if (restante <= 0) {
                this.limpiarBloqueo();
                this.alerta($('#login-alerts'), 'info', 'Ya puede volver a intentar iniciar sesión.');
                return;
            }
            const m = Math.floor(restante / 60000);
            const s = Math.floor((restante % 60000) / 1000);
            btn.disabled = true;
            btn.textContent = `Intente de nuevo en ${m}:${String(s).padStart(2, '0')}`;
        };
        clearInterval(this.temporizador);
        actualizar();
        this.temporizador = setInterval(actualizar, 1000);
    },

    init() {
        // Mostrar / ocultar contraseña
        document.addEventListener('click', (e) => {
            const b = e.target.closest('[data-action="toggle-password"]');
            if (!b) return;
            const input = b.parentElement.querySelector('input');
            const mostrar = input.type === 'password';
            input.type = mostrar ? 'text' : 'password';
            b.innerHTML = `<i class="fa-regular ${mostrar ? 'fa-eye' : 'fa-eye-slash'}"></i>`;
            b.setAttribute('aria-label', mostrar ? 'Ocultar contraseña' : 'Mostrar contraseña');
        });

        $('[data-action="forgot-password"]').addEventListener('click', () => {
            this.alerta($('#login-alerts'), 'info', 'Para restablecer su contraseña escriba a <a href="mailto:vinculacion@unah.edu.hn" class="link-plain">vinculacion@unah.edu.hn</a> desde su correo institucional.');
        });

        // Login
        $('#login-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const correo = $('#login-email');
            const pass = $('#login-password');
            const alertas = $('#login-alerts');
            [correo, pass].forEach((i) => i.classList.remove('is-invalid'));

            if (!correo.value.trim() || !pass.value) {
                if (!correo.value.trim()) correo.classList.add('is-invalid');
                if (!pass.value) pass.classList.add('is-invalid');
                this.alerta(alertas, 'error', 'Ingrese su correo institucional y su contraseña.');
                this.sacudir(form);
                return;
            }
            if (!correo.value.trim().toLowerCase().endsWith(CONFIG.DOMINIO)) {
                correo.classList.add('is-invalid');
                this.alerta(alertas, 'error', `El correo debe ser institucional (${CONFIG.DOMINIO}).`);
                this.sacudir(form);
                return;
            }

            try {
                const usuario = await conCarga($('#login-submit'), () => Api.login(correo.value, pass.value, this.rol));
                Sesion.iniciar(usuario);
                alertas.innerHTML = '';
                form.reset();
                toast(`Acceso concedido. Bienvenido, ${usuario.nombre}.`);
                Router.ir(usuario.rol === 'docente' ? '#/docente/inicio' : '#/admin/preguntas');
            } catch (err) {
                this.sacudir(form);
                if (err.codigo === 'BLOQUEADO') {
                    this.alerta(alertas, 'error', esc(err.message), 'fa-user-lock');
                    this.mostrarBloqueo(err.hasta);
                } else if (err.codigo === 'CREDENCIALES') {
                    pass.classList.add('is-invalid');
                    pass.value = '';
                    const extra = err.restantes ? (err.restantes === 1 ? ' Le queda 1 intento.' : ` Le quedan ${err.restantes} intentos.`) : '';
                    this.alerta(alertas, 'error', esc(err.message + extra));
                } else {
                    this.alerta(alertas, 'error', esc(err.message));
                }
            }
        });

        // Medidor de contraseña
        $('#reg-password').addEventListener('input', (e) => {
            const v = e.target.value;
            let nivel = 0;
            if (v.length >= 8) nivel++;
            if (/[A-Z]/.test(v) && /[a-z]/.test(v)) nivel++;
            if (/\d/.test(v)) nivel++;
            if (/[^A-Za-z0-9]/.test(v) || v.length >= 12) nivel++;
            $('#pass-meter').dataset.level = v ? String(Math.max(1, nivel)) : '0';
        });

        // Registro
        $('#registro-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const nombre = $('#reg-nombre');
            const correo = $('#reg-email');
            const p1 = $('#reg-password');
            const p2 = $('#reg-password2');
            const alertas = $('#registro-alerts');
            [nombre, correo, p1, p2].forEach((i) => i.classList.remove('is-invalid'));

            const errores = [];
            if (nombre.value.trim().length < 3) { nombre.classList.add('is-invalid'); errores.push('Ingrese su nombre completo.'); }
            if (!correo.value.trim().toLowerCase().endsWith(CONFIG.DOMINIO) || !/^[^\s@]+@[^\s@]+$/.test(correo.value.trim())) {
                correo.classList.add('is-invalid');
                errores.push(`El correo debe ser institucional (${CONFIG.DOMINIO}). Verifique e intente de nuevo.`);
            }
            if (p1.value.length < 8) { p1.classList.add('is-invalid'); errores.push('La contraseña debe tener al menos 8 caracteres.'); }
            else if (p1.value !== p2.value) { p2.classList.add('is-invalid'); errores.push('Las contraseñas no coinciden. Por favor, verifíquelas.'); }
            if (!$('#reg-terms').checked) errores.push('Debe aceptar los términos y condiciones para crear la cuenta.');

            if (errores.length) {
                alertas.innerHTML = errores.map((m) => `<div class="alert alert-error" role="alert"><i class="fa-solid fa-triangle-exclamation"></i><span>${esc(m)}</span></div>`).join('');
                this.sacudir(form);
                return;
            }

            try {
                await conCarga($('#registro-submit'), () => Api.registrar({ nombre: nombre.value, correo: correo.value, contrasena: p1.value }));
                this.alerta(alertas, 'success', 'Registro exitoso. Redirigiendo al inicio de sesión...');
                const correoGuardado = correo.value.trim().toLowerCase();
                form.reset();
                $('#pass-meter').dataset.level = '0';
                setTimeout(() => {
                    Router.ir('#/login/docente');
                    setTimeout(() => { $('#login-email').value = correoGuardado; $('#login-password').focus(); }, 80);
                }, 1500);
            } catch (err) {
                correo.classList.add('is-invalid');
                this.alerta(alertas, 'error', esc(err.message));
                this.sacudir(form);
            }
        });
    }
};

/* =====================================================================
   7c. PANEL DOCENTE
   ===================================================================== */
const Docente = {
    formularios: [],
    catalogo: [],
    historial: { pagina: 1, busqueda: '', formulario: '', orden: 'recientes' },
    quiz: null, // { doc, preguntas, indice }
    ultimoTitulo: '',

    encabezado(titulo, subtitulo = '') {
        $('#dv-title').textContent = titulo;
        $('#dv-subtitle').textContent = subtitulo;
    },

    async preparar(nav) {
        mostrarVista('view-docente');
        pintarUsuario('view-docente');
        marcarNav('view-docente', nav);
        this.catalogo = await Api.formularios({ incluirEliminados: true });
        this.formularios = this.catalogo.filter((f) => !f.eliminado);
    },

    // Los resultados históricos usan `catalogo` (incluye eliminados) para no perder nombres
    nombreFormulario(codigo) {
        return this.catalogo.find((f) => f.codigo === codigo)?.nombre || 'Formulario ' + codigo;
    },

    etiquetaResultado(c) {
        const r = Decision.resultado(c);
        if (r.sinResultado) return { html: 'Sin recomendación', clase: 'is-tie' };
        if (r.empate) return { html: `Empate ${r.codigos.join(', ')}`, clase: 'is-tie' };
        return { html: `F-${r.principal} ${esc(this.nombreFormulario(r.principal))}`, clase: '' };
    },

    /* ---------- Inicio ---------- */
    async inicio() {
        await this.preparar('inicio');
        // "Dr. Carlos Méndez" → "Dr. Méndez"; "Ana López" → "Ana"
        const partes = Sesion.usuario.nombre.trim().split(/\s+/);
        const tieneTitulo = /^(dr|dra|ing|lic|msc|mtr|mtra)\.?$/i.test(partes[0]);
        const nombreCorto = tieneTitulo && partes.length > 2 ? `${partes[0]} ${partes[partes.length - 1]}` : partes[0];
        this.encabezado(`Bienvenido, ${nombreCorto}`);
        mostrarPanel('view-docente', 'dv-inicio');

        const todos = await Api.cuestionariosDe(Sesion.usuario._id);
        const finalizados = todos.filter((c) => c.estado === 'finalizado');
        const pendientes = todos.filter((c) => c.estado === 'abandonado');
        const preguntas = await Api.preguntasActivas();

        const ultima = finalizados[0];
        if (ultima) {
            const r = Decision.resultado(ultima);
            const et = this.etiquetaResultado(ultima);
            $('#dash-ultima').innerHTML = `
                <a href="#/docente/recomendaciones/${ultima._id}" class="dash-reco">
                    <span class="dash-reco-pct">${r.sinResultado ? '—' : fmtPct(r.pct)}</span>
                    <span class="dash-reco-info">
                        <strong>${esc(ultima.titulo_trabajo)}</strong>
                        <span>${et.html} — ${haceCuanto(ultima.fecha_respuesta)}</span>
                    </span>
                </a>`;
        } else {
            $('#dash-ultima').innerHTML = '<p class="dash-empty">Aún no tienes recomendaciones. Completa tu primer cuestionario para ver aquí el formulario sugerido.</p>';
        }

        $('#dash-pendientes').innerHTML = pendientes.length
            ? pendientes.slice(0, 2).map((c) => this.filaGuardada(c, preguntas.length)).join('')
            : '<p class="dash-empty">No tienes cuestionarios a medias. Cuando salgas de uno sin terminar, podrás retomarlo desde aquí.</p>';
    },

    /* ---------- Cuestionario: título y guardados ---------- */
    filaGuardada(c, total) {
        const actual = Math.min(c.respuestas.length + 1, total);
        const pct = total ? Math.round((c.respuestas.length / total) * 100) : 0;
        // La fila entera abre el cuestionario (botón "estirado" con ::after);
        // la papelera es un botón aparte que queda por encima.
        return `
            <div class="saved-row" data-row="${c._id}">
                <button type="button" class="row-main saved-open" data-resume="${c._id}" aria-label="Continuar ${esc(c.titulo_trabajo)}">
                    <span class="row-title">${esc(c.titulo_trabajo)}</span>
                    <span class="row-meta"><span>Última respuesta: ${haceCuanto(Decision.actividad(c)).toLowerCase()} — ${fechaCorta(Decision.actividad(c))}</span></span>
                </button>
                <span class="status-badge status-pending">Sin finalizar</span>
                <span class="mini-progress" title="${pct}% completado"><i style="width:${pct}%"></i></span>
                <span class="step-pill">Pregunta ${actual}/${total}</span>
                <button type="button" class="icon-btn is-danger saved-delete" data-discard="${c._id}" title="Eliminar cuestionario" aria-label="Eliminar ${esc(c.titulo_trabajo)}"><i class="fa-regular fa-trash-can"></i></button>
                <i class="fa-solid fa-chevron-right" aria-hidden="true"></i>
            </div>`;
    },

    /** Elimina un cuestionario sin finalizar desde la lista (con confirmación). */
    async descartarGuardado(id, fila) {
        const c = await Api.cuestionario(id);
        if (!c) return;
        const n = c.respuestas.length;
        const ok = await Modal.abrir({
            titulo: '¿Eliminar este cuestionario?',
            texto: `"${c.titulo_trabajo}" y ${n === 1 ? 'su respuesta guardada' : `sus ${n} respuestas guardadas`} se eliminarán. No podrá recuperarlo.`,
            icono: 'fa-regular fa-trash-can',
            peligro: true,
            confirmar: 'Eliminar cuestionario'
        });
        if (!ok) return;

        try {
            await Api.eliminarCuestionario(id, Sesion.usuario._id);
        } catch (err) {
            toast(err.message, 'error');
            return;
        }
        if (this.quiz?.doc._id === id) this.quiz = null;
        toast('Cuestionario eliminado.');

        // Animar la salida de la fila presionada y actualizar su lista
        const enInicio = !!fila?.closest('#dash-pendientes');
        if (fila && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            await fila.animate(
                [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(24px)' }],
                { duration: 220, easing: 'ease-in' }
            ).finished.catch(() => {});
        }
        // Quitar también la copia que pueda haber en la otra vista (inicio / cuestionario)
        $$(`.saved-row[data-row="${id}"]`).forEach((f) => f.remove());
        if (enInicio) {
            await this.inicio(); // muestra el siguiente pendiente o el mensaje vacío
            return;
        }
        if (!$('#saved-list .saved-row')) {
            $('#saved-block').classList.add('hide');
            $('#project-title').focus();
        }
    },

    async cuestionario() {
        await this.preparar('cuestionario');
        this.encabezado('Cuestionario de Diagnóstico', 'Encuentra el formulario ideal para tu proyecto');
        mostrarPanel('view-docente', 'dv-cuestionario');

        const pendientes = (await Api.cuestionariosDe(Sesion.usuario._id)).filter((c) => c.estado === 'abandonado');
        const total = (await Api.preguntasActivas()).length;
        $('#saved-block').classList.toggle('hide', pendientes.length === 0);
        $('#saved-list').innerHTML = pendientes.map((c) => this.filaGuardada(c, total)).join('');

        const input = $('#project-title');
        input.value = this.ultimoTitulo;
        this.ultimoTitulo = '';
        input.classList.remove('is-invalid');
        const hint = $('#project-title-hint');
        hint.classList.remove('is-error');
        hint.textContent = 'Ingrese un título descriptivo que identifique su actividad de vinculación. Este título aparecerá en su recomendación y en el historial.';
        if (!pendientes.length) setTimeout(() => input.focus(), 60);
    },

    async iniciarQuiz(titulo) {
        const preguntas = await Api.preguntasActivas();
        if (!preguntas.length) {
            toast('El banco de preguntas no tiene preguntas activas. Contacte a la DVUS.', 'error');
            return;
        }
        this.quiz = {
            doc: {
                _id: nuevoId(),
                usuario_id: Sesion.usuario._id,
                titulo_trabajo: titulo,
                fecha_respuesta: new Date().toISOString(),
                fecha_ultima_actividad: new Date().toISOString(),
                respuestas: [],
                puntaje_acumulado: {},
                porcentaje_por_formulario: {},
                formulario_recomendado: null,
                estado: 'abandonado',
                eliminado: false,
                fecha_eliminacion: null
            },
            preguntas,
            indice: 0,
            guardado: false
        };
        Router.ir('#/docente/cuestionario/preguntas');
    },

    async reanudarQuiz(id) {
        const doc = await Api.cuestionario(id);
        if (!doc || doc.usuario_id !== Sesion.usuario._id) return;
        const preguntas = await Api.preguntasActivas();
        const codigos = new Set(preguntas.map((p) => p.codigo));
        // Conserva solo respuestas de preguntas que siguen activas
        doc.respuestas = doc.respuestas.filter((r) => codigos.has(r.pregunta_codigo));
        const respondidas = new Set(doc.respuestas.map((r) => r.pregunta_codigo));
        let indice = preguntas.findIndex((p) => !respondidas.has(p.codigo));
        if (indice === -1) indice = preguntas.length - 1;
        this.quiz = { doc, preguntas, indice, guardado: true };
        Router.ir('#/docente/cuestionario/preguntas');
    },

    async preguntasVista() {
        if (!this.quiz) return Router.ir('#/docente/cuestionario');
        await this.preparar('cuestionario');
        this.encabezado('Cuestionario de Diagnóstico', 'Encuentra el formulario ideal para tu proyecto');
        mostrarPanel('view-docente', 'dv-preguntas');
        $('#quiz-titulo').textContent = this.quiz.doc.titulo_trabajo;
        this.pintarPregunta(null);
    },

    respuestaDe(codigo) {
        return this.quiz.doc.respuestas.find((r) => r.pregunta_codigo === codigo)?.respuesta || null;
    },

    pintarPregunta(direccion) {
        const { preguntas, indice, doc } = this.quiz;
        const p = preguntas[indice];
        const total = preguntas.length;
        const respondidas = doc.respuestas.length;
        const pct = Math.round((respondidas / total) * 100);

        $('#progress-current').textContent = indice + 1;
        $('#progress-total').textContent = total;
        $('#progress-percent-value').textContent = pct;
        const fill = $('#progress-fill');
        const anterior = parseFloat(fill.style.width) || 0;
        fill.style.width = pct + '%';
        if (pct > anterior) {
            fill.classList.remove('is-advancing');
            void fill.offsetWidth;
            fill.classList.add('is-advancing');
        }
        $('#progress-bar').setAttribute('aria-valuenow', pct);

        $('#question-code').textContent = p.codigo;
        $('#question-title').textContent = p.texto_pregunta;
        const actual = this.respuestaDe(p.codigo);
        $$('input[name="question-answer"]').forEach((r) => { r.checked = r.value === actual; });

        $('#btn-prev-question').disabled = indice === 0;
        $('#btn-prev-question').style.visibility = indice === 0 ? 'hidden' : 'visible';
        const ultimo = indice === total - 1;
        const btnNext = $('#btn-next-question');
        btnNext.textContent = ultimo ? 'Ver resultado' : 'Siguiente';
        btnNext.disabled = !actual;

        const stage = $('#question-stage');
        stage.classList.remove('slide-next', 'slide-prev');
        if (direccion) {
            void stage.offsetWidth;
            stage.classList.add(direccion === 'next' ? 'slide-next' : 'slide-prev');
        }
    },

    async responder(valor) {
        const { preguntas, indice, doc } = this.quiz;
        const p = preguntas[indice];
        const existente = doc.respuestas.find((r) => r.pregunta_codigo === p.codigo);
        if (existente) existente.respuesta = valor;
        else doc.respuestas.push({ pregunta_codigo: p.codigo, texto_pregunta: p.texto_pregunta, respuesta: valor });

        // Mantener el orden del cuestionario en el arreglo de respuestas
        const orden = new Map(preguntas.map((q, i) => [q.codigo, i]));
        doc.respuestas.sort((a, b) => orden.get(a.pregunta_codigo) - orden.get(b.pregunta_codigo));

        // Guardar avance (queda como "abandonado" hasta finalizar)
        Object.assign(doc, Decision.calcular(doc.respuestas, preguntas, this.formularios), {
            formulario_recomendado: null,
            estado: 'abandonado',
            fecha_ultima_actividad: new Date().toISOString()
        });
        await Api.guardarCuestionario(doc);
        this.quiz.guardado = true;

        $('#btn-next-question').disabled = false;
        const pct = Math.round((doc.respuestas.length / preguntas.length) * 100);
        $('#progress-percent-value').textContent = pct;
        const fill = $('#progress-fill');
        if (pct > (parseFloat(fill.style.width) || 0)) {
            fill.style.width = pct + '%';
            fill.classList.remove('is-advancing');
            void fill.offsetWidth;
            fill.classList.add('is-advancing');
        }
    },

    async siguiente() {
        const q = this.quiz;
        if (!this.respuestaDe(q.preguntas[q.indice].codigo)) return;
        if (q.indice < q.preguntas.length - 1) {
            q.indice++;
            this.pintarPregunta('next');
            return;
        }
        await this.finalizar();
    },

    anterior() {
        if (this.quiz.indice === 0) return;
        this.quiz.indice--;
        this.pintarPregunta('prev');
    },

    async finalizar() {
        const { doc, preguntas } = this.quiz;
        const faltantes = preguntas.filter((p) => !this.respuestaDe(p.codigo));
        if (faltantes.length) {
            this.quiz.indice = preguntas.indexOf(faltantes[0]);
            this.pintarPregunta('prev');
            toast(`Falta responder la pregunta ${faltantes[0].codigo}.`, 'error');
            return;
        }
        Object.assign(doc, Decision.calcular(doc.respuestas, preguntas, this.formularios), {
            estado: 'finalizado',
            fecha_respuesta: new Date().toISOString(),
            fecha_ultima_actividad: new Date().toISOString()
        });
        await conCarga($('#btn-next-question'), () => Api.guardarCuestionario(doc));
        this.quiz = null;
        Router.ir(`#/docente/cuestionario/resultado/${doc._id}`);
    },

    async salirQuiz() {
        const q = this.quiz;
        const conAvance = q && q.doc.respuestas.length > 0;
        const res = await Modal.abrir({
            titulo: '¿Salir del cuestionario?',
            texto: conAvance
                ? `Puede guardar su avance (${q.doc.respuestas.length} de ${q.preguntas.length} preguntas) para continuarlo después desde la sección Cuestionario, o eliminarlo si ya no desea completarlo.`
                : 'Aún no ha respondido ninguna pregunta, por lo que no se guardará nada.',
            icono: 'fa-regular fa-circle-xmark',
            confirmar: conAvance ? 'Guardar y salir' : 'Salir del cuestionario',
            cancelar: 'Seguir respondiendo',
            extra: conAvance ? 'Eliminar' : ''
        });
        if (!res) return;

        if (res === 'extra') {
            try {
                await Api.eliminarCuestionario(q.doc._id, Sesion.usuario._id);
            } catch (err) {
                toast(err.message, 'error');
                return;
            }
            this.quiz = null;
            toast('Cuestionario eliminado.');
            Router.ir('#/docente/cuestionario');
            return;
        }

        this.quiz = null;
        if (conAvance) toast('Avance guardado. Puede continuar cuando quiera.', 'info');
        Router.ir('#/docente/cuestionario');
    },

    /* ---------- Resultado ---------- */
    async resultado(id) {
        await this.preparar('cuestionario');
        const c = await Api.cuestionario(id);
        if (!c || c.usuario_id !== Sesion.usuario._id || c.estado !== 'finalizado') return Router.ir('#/docente/recomendaciones');
        const r = Decision.resultado(c);
        this.encabezado('Resultado del cuestionario', c.titulo_trabajo);

        if (r.sinResultado) {
            this.ultimoTitulo = c.titulo_trabajo;
            mostrarPanel('view-docente', 'dv-sin-resultado');
            return;
        }
        mostrarPanel('view-docente', 'dv-resultado');

        $('#res-badge').textContent = r.empate ? 'Empate entre formularios' : 'Formulario recomendado';
        $('#res-match').textContent = `${fmtPct(r.pct)} de coincidencia`;
        if (r.empate) {
            $('#res-code').textContent = r.codigos.map((x) => 'F-' + x).join(' / ');
            $('#res-name').textContent = r.codigos.map((x) => this.nombreFormulario(x)).join(' / ');
            $('#res-desc').textContent = 'Sus respuestas coinciden por igual con más de un formulario. Revise la descripción de cada uno y confirme con la DVUS cuál corresponde.';
        } else {
            const f = this.catalogo.find((x) => x.codigo === r.principal);
            $('#res-code').textContent = 'Formulario ' + r.principal;
            $('#res-name').textContent = f?.nombre || '';
            $('#res-desc').textContent = f?.descripcion || '';
        }
        $('#res-tie').classList.toggle('hide', !r.empate);
        $('#res-tie-text').textContent = r.empate ? Decision.textoEmpate(r.codigos, r.pct) : '';
        $('#res-detail-link').href = `#/docente/recomendaciones/${c._id}`;
        renderBarras($('#res-bars'), c, this.catalogo);
    },

    /* ---------- Historial ---------- */
    async recomendaciones() {
        await this.preparar('recomendaciones');
        this.encabezado('Mis recomendaciones', 'Historial de cuestionarios completados y formularios sugeridos');
        const finalizados = (await Api.cuestionariosDe(Sesion.usuario._id)).filter((c) => c.estado === 'finalizado');

        if (!finalizados.length) {
            mostrarPanel('view-docente', 'dv-historial-vacio');
            return;
        }
        mostrarPanel('view-docente', 'dv-historial');

        const sel = $('#hist-form');
        const valor = this.historial.formulario;
        sel.innerHTML = '<option value="">Formulario: Todos</option>' +
            this.formularios.map((f) => `<option value="${f.codigo}">Formulario: F-${f.codigo}</option>`).join('') +
            '<option value="empate">Formulario: Empates</option>';
        sel.value = valor;
        $('#hist-search').value = this.historial.busqueda;
        $('#hist-sort').value = this.historial.orden;

        this.listaFinalizados = finalizados;
        this.pintarHistorial();
    },

    pintarHistorial() {
        const h = this.historial;
        const q = h.busqueda.trim().toLowerCase();
        let lista = this.listaFinalizados.filter((c) => {
            const r = Decision.resultado(c);
            if (q && !c.titulo_trabajo.toLowerCase().includes(q)) return false;
            if (h.formulario === 'empate') return r.empate;
            if (h.formulario) return r.codigos.includes(h.formulario);
            return true;
        });
        lista = lista.sort((a, b) => {
            if (h.orden === 'antiguos') return new Date(a.fecha_respuesta) - new Date(b.fecha_respuesta);
            if (h.orden === 'coincidencia') return Decision.resultado(b).pct - Decision.resultado(a).pct;
            return new Date(b.fecha_respuesta) - new Date(a.fecha_respuesta);
        });

        const porPagina = CONFIG.POR_PAGINA_HISTORIAL;
        const paginas = Math.max(1, Math.ceil(lista.length / porPagina));
        h.pagina = Math.min(h.pagina, paginas);
        const pagina = lista.slice((h.pagina - 1) * porPagina, h.pagina * porPagina);

        $('#hist-list').innerHTML = pagina.length
            ? pagina.map((c, i) => {
                const r = Decision.resultado(c);
                const et = this.etiquetaResultado(c);
                return `
                <a href="#/docente/recomendaciones/${c._id}" class="history-row" style="animation-delay:${i * 40}ms">
                    <span class="row-main">
                        <span class="row-title">${esc(c.titulo_trabajo)}</span>
                        <span class="row-meta">
                            <span>${haceCuanto(c.fecha_respuesta)} — ${fechaCorta(c.fecha_respuesta)}</span>
                            <span>Evaluado por ${esc(Sesion.usuario.nombre)}</span>
                        </span>
                    </span>
                    <span class="form-chip-cell"><span class="form-chip ${et.clase}">${et.html}</span></span>
                    <span class="pct-block"><strong>${r.sinResultado ? '—' : fmtPct(r.pct)}</strong><span>coincidencia</span></span>
                    <i class="fa-solid fa-chevron-right"></i>
                </a>`;
            }).join('')
            : '<p class="no-results">No hay recomendaciones que coincidan con la búsqueda. Pruebe con otro título o quite los filtros.</p>';

        renderPaginador($('#hist-pagination'), {
            pagina: h.pagina, total: lista.length, porPagina, etiqueta: 'resultados',
            alCambiar: (p) => { h.pagina = p; this.pintarHistorial(); }
        });
    },

    /* ---------- Detalle ---------- */
    async detalle(id) {
        await this.preparar('recomendaciones');
        const c = await Api.cuestionario(id);
        if (!c || c.usuario_id !== Sesion.usuario._id || c.estado !== 'finalizado') {
            toast('No se encontró esa recomendación.', 'error');
            return Router.ir('#/docente/recomendaciones');
        }
        this.encabezado('Detalle de recomendación', 'Resultado del análisis de su actividad de vinculación');
        mostrarPanel('view-docente', 'dv-detalle');
        this.detalleActual = c;

        const r = Decision.resultado(c);
        $('#det-titulo').textContent = c.titulo_trabajo;
        $('#det-fecha').textContent = `Cuestionario completado el ${fechaLarga(c.fecha_respuesta)}`;
        $('#det-match').textContent = r.sinResultado ? 'Sin coincidencia' : `${fmtPct(r.pct)} coincidencia`;

        let titulo; let desc; let pasos;
        if (r.sinResultado) {
            titulo = 'Sin recomendación clara';
            desc = 'Ninguna respuesta coincidió con las características de los formularios 001 a 004, por lo que el formulario no está dentro de las opciones a decidir.';
            pasos = ['Revise si su actividad corresponde a vinculación universidad-sociedad.', 'Repita el cuestionario verificando cada respuesta.', 'Consulte directamente con la DVUS (vinculacion@unah.edu.hn).'];
        } else if (r.empate) {
            titulo = r.codigos.map((x) => `Formulario ${x} — ${this.nombreFormulario(x)}`).join(' / ');
            desc = 'Sus respuestas coinciden por igual con más de un formulario.';
            pasos = [
                'Descargue esta recomendación para presentarla en la consulta.',
                `Consulte con la DVUS cuál formulario aplica (${listaY(r.codigos.map((x) => 'F-' + x))}).`,
                'Presente la documentación ante la coordinación de la Dirección de Vinculación Universidad-Sociedad (DVUS).'
            ];
        } else {
            const f = this.catalogo.find((x) => x.codigo === r.principal);
            titulo = `Formulario ${r.principal} — ${f?.nombre || ''}`;
            desc = `Según sus respuestas, su actividad se alinea principalmente con este formulario. ${f?.descripcion || ''}`;
            if (f?.eliminado) desc += ' La DVUS eliminó este formulario después de su cuestionario: consulte con la DVUS qué formulario lo reemplaza.';
            pasos = [
                'Descargue la recomendación oficial con el botón de abajo.',
                `Complete los campos específicos requeridos en el Formulario F-${r.principal}.`,
                'Presente la documentación ante la coordinación de la Dirección de Vinculación Universidad-Sociedad (DVUS).'
            ];
        }
        $('#det-form').textContent = titulo;
        $('#det-desc').textContent = desc;
        $('#det-tie').classList.toggle('hide', !r.empate);
        $('#det-tie-text').textContent = r.empate ? Decision.textoEmpate(r.codigos, r.pct) : '';
        $('#det-steps').innerHTML = pasos.map((p) => `<li>${esc(p)}</li>`).join('');

        renderBarras($('#det-bars'), c, this.catalogo);

        const si = c.respuestas.filter((x) => Decision.clave(x.respuesta) === 'si').length;
        $('#det-count').textContent = `${c.respuestas.length} preguntas, ${si} afirmativas`;
        $('#det-answers').innerHTML = c.respuestas.map((x) => {
            const esSi = Decision.clave(x.respuesta) === 'si';
            return `<li><span class="ans-code">${esc(x.pregunta_codigo)}</span><span>${esc(x.texto_pregunta)}</span><span class="ans-val ${esSi ? 'ans-si' : 'ans-no'}">${esSi ? 'Sí' : 'No'}</span></li>`;
        }).join('');
        $('.answers-box').open = false;
    },

    descargar() {
        const box = $('.answers-box');
        const estabaAbierto = box.open;
        box.open = true;
        const tituloOriginal = document.title;
        document.title = `Recomendación DVUS - ${this.detalleActual?.titulo_trabajo || ''}`.slice(0, 120);
        window.print();
        document.title = tituloOriginal;
        box.open = estabaAbierto;
    },

    init() {
        // Formulario de título
        $('#title-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const input = $('#project-title');
            const hint = $('#project-title-hint');
            const titulo = input.value.trim().replace(/\s+/g, ' ');
            if (titulo.length < 5) {
                input.classList.add('is-invalid');
                hint.classList.add('is-error');
                hint.textContent = titulo ? 'El título debe tener al menos 5 caracteres para identificar su actividad.' : 'Ingrese el título de su trabajo o actividad para continuar.';
                input.focus();
                return;
            }
            input.classList.remove('is-invalid');
            hint.classList.remove('is-error');
            await this.iniciarQuiz(titulo);
        });
        $('#project-title').addEventListener('input', (e) => {
            if (e.target.value.trim().length >= 5) {
                e.target.classList.remove('is-invalid');
                $('#project-title-hint').classList.remove('is-error');
            }
        });

        // Retomar o eliminar un cuestionario guardado
        document.addEventListener('click', (e) => {
            const borrar = e.target.closest('[data-discard]');
            if (borrar) { this.descartarGuardado(borrar.dataset.discard, borrar.closest('.saved-row')); return; }
            const b = e.target.closest('[data-resume]');
            if (b) this.reanudarQuiz(b.dataset.resume);
        });

        // Respuestas y navegación del cuestionario
        $$('input[name="question-answer"]').forEach((r) => r.addEventListener('change', () => this.responder(r.value)));
        $('#btn-next-question').addEventListener('click', () => this.siguiente());
        $('#btn-prev-question').addEventListener('click', () => this.anterior());
        $('[data-action="exit-quiz"]').addEventListener('click', () => this.salirQuiz());

        // Atajos de teclado: S / N responden, Enter avanza, flechas navegan
        document.addEventListener('keydown', (e) => {
            if (!this.quiz || $('#dv-preguntas').classList.contains('hide') || $('#view-docente').classList.contains('hide')) return;
            if (!$('#modal').classList.contains('hide')) return;
            if (e.target.matches('input[type="text"], input[type="search"], textarea, select')) return;
            if (e.ctrlKey || e.metaKey || e.altKey) return;
            const k = e.key.toLowerCase();
            const enBoton = !!e.target.closest('button, a');
            const enRadio = e.target.matches('input[type="radio"]');
            if (k === 's' || k === 'n') {
                const radio = $(`input[name="question-answer"][value="${k === 's' ? 'sí' : 'no'}"]`);
                if (!radio.checked) {
                    radio.checked = true;
                    radio.dispatchEvent(new Event('change'));
                }
                radio.focus();
            } else if (k === 'enter' && !enBoton) {
                if (!$('#btn-next-question').disabled) { e.preventDefault(); this.siguiente(); }
            } else if (k === 'arrowright' && !enBoton && !enRadio) {
                if (!$('#btn-next-question').disabled) this.siguiente();
            } else if (k === 'arrowleft' && !enBoton && !enRadio) {
                this.anterior();
            }
        });

        // Repetir cuestionario (pantalla sin resultado)
        $('[data-action="repeat-quiz"]').addEventListener('click', () => {
            const titulo = this.ultimoTitulo;
            if (titulo) this.iniciarQuiz(titulo);
            else Router.ir('#/docente/cuestionario');
        });

        // Filtros del historial
        let t;
        $('#hist-search').addEventListener('input', (e) => {
            clearTimeout(t);
            t = setTimeout(() => { this.historial.busqueda = e.target.value; this.historial.pagina = 1; this.pintarHistorial(); }, 180);
        });
        $('#hist-form').addEventListener('change', (e) => { this.historial.formulario = e.target.value; this.historial.pagina = 1; this.pintarHistorial(); });
        $('#hist-sort').addEventListener('change', (e) => { this.historial.orden = e.target.value; this.historial.pagina = 1; this.pintarHistorial(); });

        $('[data-action="download-reco"]').addEventListener('click', () => this.descargar());
    }
};

/* =====================================================================
   7d. PANEL ADMINISTRADOR
   ===================================================================== */
const Admin = {
    formularios: [],
    catalogo: [], // incluye formularios eliminados (para resultados históricos)
    banco: { pagina: 1, busqueda: '', estado: '' },
    usuariosFiltro: { busqueda: '', rol: '' },
    respFiltro: { busqueda: '', estado: '', formulario: '' },
    respAbiertas: new Set(),
    edicion: null,

    async preparar(nav) {
        mostrarVista('view-admin');
        pintarUsuario('view-admin');
        marcarNav('view-admin', nav);
        this.catalogo = await Api.formularios({ incluirEliminados: true });
        this.formularios = this.catalogo.filter((f) => !f.eliminado);
    },

    /** Formulario que apoya una pregunta. */
    formularioDe(p) {
        return p.formulario_apoyado || null;
    },

    /** Aplica las reglas de mínimo/máximo; si el cambio no se permite, explica el motivo. */
    puedeCambiar(antes, despues) {
        const error = Reglas.validarCambio(antes, despues, this.formularios);
        if (error) {
            toast(error, 'error');
            return false;
        }
        return true;
    },

    /* ---------- Banco de preguntas ---------- */
    async preguntas() {
        await this.preparar('preguntas');
        mostrarPanel('view-admin', 'ad-preguntas');
        $('#bank-search').value = this.banco.busqueda;
        $('#bank-status').value = this.banco.estado;
        await this.pintarBanco();
    },

    async pintarBanco(resaltar = null) {
        const todas = await Api.preguntas();
        const activas = todas.filter((p) => p.activo);
        const n = Reglas.conteo(todas);
        const { MIN_PREGUNTAS_FORMULARIO: MIN, MAX_PREGUNTAS_FORMULARIO: MAX } = CONFIG;

        // Resumen: activas, total y preguntas por formulario (debe estar entre 5 y 10)
        $('#bank-stats').innerHTML = `
            <span class="stat-chip"><strong>${activas.length}</strong> activas</span>
            <span class="stat-chip"><strong>${todas.length}</strong> en el banco</span>
            ${this.formularios.filter((f) => f.activo).map((f) => {
                const k = n[f.codigo] || 0;
                const fuera = k < MIN || k > MAX;
                const titulo = fuera
                    ? `Debe tener entre ${MIN} y ${MAX} preguntas activas`
                    : `${k} preguntas activas: cada una vale ${fmtPct(Reglas.peso(k))}`;
                return `<span class="stat-chip ${fuera ? 'is-warn' : ''}" title="${titulo}"><strong>${k}/${MAX}</strong> F-${f.codigo}</span>`;
            }).join('')}`;

        const b = this.banco;
        const q = b.busqueda.trim().toLowerCase();
        const lista = todas.filter((p) => {
            if (b.estado === 'activa' && !p.activo) return false;
            if (b.estado === 'inactiva' && p.activo) return false;
            return !q || p.codigo.toLowerCase().includes(q) || p.texto_pregunta.toLowerCase().includes(q);
        });

        const porPagina = CONFIG.POR_PAGINA_BANCO;
        b.pagina = Math.min(b.pagina, Math.max(1, Math.ceil(lista.length / porPagina)));
        const pagina = lista.slice((b.pagina - 1) * porPagina, b.pagina * porPagina);

        $('#bank-rows').innerHTML = pagina.length
            ? pagina.map((p, i) => {
                const f = this.formularioDe(p);
                return `
                <tr class="${p.activo ? '' : 'is-inactive'} ${resaltar === p._id ? 'row-flash' : ''}" style="animation-delay:${i * 25}ms">
                    <td class="col-code-cell">${esc(p.codigo)}</td>
                    <td class="cell-text">${esc(p.texto_pregunta)}</td>
                    <td>${f
                        ? `<span class="form-chip">F-${esc(f)}</span><small class="apoyo-note">si responde ${p.respuesta_apoyo === 'no' ? '"no"' : '"sí"'}</small>`
                        : '<span class="form-chip is-tie">Sin formulario</span>'}</td>
                    <td><span class="status-badge ${p.activo ? 'status-active' : 'status-inactive'}" ${!p.activo && p.desactivada_por_formulario ? `title="Desactivada junto con el formulario ${esc(p.desactivada_por_formulario)}; volverá al reactivarlo."` : ''}>${p.activo ? 'Activa' : 'Inactiva'}</span>${!p.activo && p.desactivada_por_formulario ? `<small class="status-note">Con F-${esc(p.desactivada_por_formulario)}</small>` : ''}</td>
                    <td class="col-date">${fechaHora(p.fecha_modificacion)}</td>
                    <td class="col-actions">
                        <a href="#/admin/preguntas/${p._id}" class="icon-btn" title="Editar pregunta" aria-label="Editar ${esc(p.codigo)}"><i class="fa-solid fa-pen"></i></a>
                        <button type="button" class="icon-btn ${p.activo ? 'is-on' : ''}" data-toggle-q="${p._id}" title="${p.activo ? 'Desactivar' : 'Activar'}" aria-label="${p.activo ? 'Desactivar' : 'Activar'} ${esc(p.codigo)}"><i class="fa-solid ${p.activo ? 'fa-toggle-on' : 'fa-toggle-off'}"></i></button>
                        <button type="button" class="icon-btn is-danger" data-delete-q="${p._id}" title="Eliminar pregunta" aria-label="Eliminar ${esc(p.codigo)}"><i class="fa-regular fa-trash-can"></i></button>
                    </td>
                </tr>`;
            }).join('')
            : `<tr><td colspan="6" class="no-results">${todas.length ? 'No hay preguntas que coincidan con la búsqueda.' : 'El banco está vacío. Use "Agregar pregunta" para crear la primera.'}</td></tr>`;

        renderPaginador($('#bank-pagination'), {
            pagina: b.pagina, total: lista.length, porPagina, etiqueta: 'preguntas',
            alCambiar: (p) => { b.pagina = p; this.pintarBanco(); }
        });
    },

    async togglePregunta(id) {
        const p = await Api.pregunta(id);
        if (!p) return;
        const todas = await Api.preguntas();
        const despues = todas.map((x) => (x._id === id ? { ...x, activo: !x.activo } : x));
        if (!this.puedeCambiar(todas, despues)) return;
        try {
            await Api.guardarPregunta({ ...p, activo: !p.activo });
            toast(`Pregunta ${p.codigo} ${p.activo ? 'desactivada' : 'activada'}.`);
            await this.pintarBanco(id);
        } catch (err) {
            toast(err.message, 'error');
        }
    },

    async eliminarPregunta(id) {
        const p = await Api.pregunta(id);
        if (!p) return;
        const todas = await Api.preguntas();
        if (!this.puedeCambiar(todas, todas.filter((x) => x._id !== id))) return;
        const ok = await Modal.abrir({
            titulo: `¿Eliminar la pregunta ${p.codigo}?`,
            texto: `"${p.texto_pregunta}" se quitará del banco y dejará de mostrarse en el cuestionario. Los cuestionarios ya respondidos conservan su copia histórica. Si solo quiere ocultarla temporalmente, desactívela.`,
            icono: 'fa-regular fa-trash-can',
            peligro: true,
            confirmar: 'Eliminar pregunta'
        });
        if (!ok) return;
        try {
            await Api.eliminarPregunta(id);
            toast('Pregunta eliminada correctamente.');
            await this.pintarBanco();
        } catch (err) {
            toast(err.message, 'error');
        }
    },

    /* ---------- Agregar / editar ---------- */
    async editar(id) {
        await this.preparar('preguntas');
        const esNueva = id === 'nueva';
        const todas = await Api.preguntas();
        let p;
        if (esNueva) {
            p = {
                codigo: await Api.siguienteCodigo(),
                texto_pregunta: '',
                orden: todas.reduce((m, x) => Math.max(m, Number(x.orden) || 0), 0) + 1,
                formulario_apoyado: null,
                respuesta_apoyo: 'sí',
                activo: true
            };
        } else {
            p = await Api.pregunta(id);
            if (!p) {
                toast('La pregunta no existe en el banco.', 'error');
                return Router.ir('#/admin/preguntas');
            }
        }
        this.edicion = { id: esNueva ? null : p._id, original: p, todas };
        mostrarPanel('view-admin', 'ad-editar');

        $('#edit-crumb').textContent = esNueva ? 'Agregar pregunta' : `Editar pregunta ${p.codigo}`;
        $('#edit-title').textContent = esNueva ? 'Agregar Pregunta' : 'Editar Pregunta';
        $('#edit-submit').textContent = esNueva ? 'Agregar pregunta' : 'Guardar cambios';
        $('#edit-codigo').value = p.codigo;
        $('#edit-orden').value = p.orden;
        $('#edit-activo').checked = p.activo;
        $('#edit-activo-text').textContent = p.activo ? 'Activa' : 'Inactiva';
        const texto = $('#edit-texto');
        texto.value = p.texto_pregunta;
        texto.classList.remove('is-invalid');
        $('#edit-texto-error').classList.add('hide');
        $$('input[name="edit-respuesta"]').forEach((r) => { r.checked = r.value === (p.respuesta_apoyo === 'no' ? 'no' : 'sí'); });

        this.pintarApoyo(p.formulario_apoyado);
        setTimeout(() => texto.focus(), 60);
    },

    /** Lista de formularios para elegir a cuál apoya la pregunta (solo uno). */
    pintarApoyo(seleccion) {
        const { MIN_PREGUNTAS_FORMULARIO: MIN, MAX_PREGUNTAS_FORMULARIO: MAX } = CONFIG;
        const o = this.edicion.original;
        const n = Reglas.conteo(this.edicion.todas);
        $('#edit-apoyo').innerHTML = this.formularios.map((f) => {
            const k = n[f.codigo] || 0;
            const yaCuenta = !!o._id && o.activo && o.formulario_apoyado === f.codigo;
            const lleno = k >= MAX && !yaCuenta;
            const deshabilitado = !f.activo || lleno;
            const nota = !f.activo
                ? 'Formulario inactivo: actívelo para asignarle preguntas.'
                : lleno
                    ? `Ya tiene ${MAX} preguntas activas (máximo).`
                    : esc(f.descripcion.split('.')[0]) + '.';
            return `
            <label class="apoyo-option ${deshabilitado ? 'is-disabled' : ''}">
                <input type="radio" name="edit-formulario" value="${esc(f.codigo)}" ${f.codigo === seleccion ? 'checked' : ''} ${deshabilitado && f.codigo !== seleccion ? 'disabled' : ''}>
                <span class="apoyo-radio" aria-hidden="true"></span>
                <span class="apoyo-text">
                    <strong>F-${esc(f.codigo)} ${esc(f.nombre)}</strong>
                    <span>${nota}</span>
                </span>
                <span class="apoyo-count ${f.activo && (k < MIN || k > MAX) ? 'is-warn' : ''}" title="Preguntas activas que apoyan a este formulario">${k}/${MAX}</span>
            </label>`;
        }).join('');
        this.actualizarInfoApoyo();
    },

    /** Datos de la pregunta según el formulario de edición (sin validar). */
    datosEdicion() {
        const o = this.edicion.original;
        const datos = {
            ...(this.edicion.id ? o : {}),
            texto_pregunta: $('#edit-texto').value.trim().replace(/\s+/g, ' '),
            orden: Number($('#edit-orden').value),
            activo: $('#edit-activo').checked,
            formulario_apoyado: $('input[name="edit-formulario"]:checked')?.value || null,
            respuesta_apoyo: $('input[name="edit-respuesta"]:checked')?.value === 'no' ? 'no' : 'sí'
        };
        delete datos.logica_decision; // campo del modelo anterior
        if (this.edicion.id) datos._id = this.edicion.id;
        return datos;
    },

    /** Muestra en vivo cuánto valdrá cada pregunta y si el cambio rompe el mínimo/máximo. */
    actualizarInfoApoyo() {
        if (!this.edicion) return;
        const datos = this.datosEdicion();
        const todas = this.edicion.todas;
        const despues = this.edicion.id ? todas.map((x) => (x._id === datos._id ? { ...x, ...datos } : x)) : [...todas, datos];
        const d = Reglas.conteo(despues);
        const sel = datos.formulario_apoyado;
        const origen = this.edicion.original.activo ? this.edicion.original.formulario_apoyado : null;
        const resp = datos.respuesta_apoyo === 'no' ? '"no"' : '"sí"';

        let info;
        if (!sel) info = 'Elija el formulario que apoyará esta pregunta.';
        else if (!datos.activo) info = `La pregunta está inactiva: no sumará a F-${sel} hasta activarla.`;
        else info = `Si el docente responde ${resp}, suma a F-${sel}. F-${sel} tendrá ${d[sel]} preguntas activas: cada una valdrá ${fmtPct(Reglas.peso(d[sel]))}.`;
        if (origen && origen !== sel && this.edicion.id) {
            info += ` F-${origen} quedará con ${d[origen] || 0} preguntas activas.`;
        }
        $('#edit-apoyo-info').textContent = info;

        const error = sel ? Reglas.validarCambio(todas, despues, this.formularios) : null;
        const err = $('#edit-apoyo-error');
        err.textContent = error || '';
        err.classList.toggle('hide', !error);
    },

    async guardarEdicion() {
        const texto = $('#edit-texto');
        const errTexto = $('#edit-texto-error');
        const datos = this.datosEdicion();
        const txt = datos.texto_pregunta;
        let ok = true;

        if (txt.length < 10) {
            texto.classList.add('is-invalid');
            errTexto.textContent = txt ? 'La pregunta es demasiado corta. Escríbala completa para que el docente la entienda.' : 'Escriba el texto de la pregunta.';
            errTexto.classList.remove('hide');
            ok = false;
        } else if (!/\?\s*$/.test(txt)) {
            texto.classList.add('is-invalid');
            errTexto.textContent = 'Redacte el texto como pregunta cerrada (sí/no) terminada en "?".';
            errTexto.classList.remove('hide');
            ok = false;
        } else {
            texto.classList.remove('is-invalid');
            errTexto.classList.add('hide');
        }

        if (!Number.isInteger(datos.orden) || datos.orden < 1 || datos.orden > 999) {
            $('#edit-orden').classList.add('is-invalid');
            ok = false;
            toast('El orden debe ser un número entero mayor que 0.', 'error');
        } else {
            $('#edit-orden').classList.remove('is-invalid');
        }

        const errApoyo = $('#edit-apoyo-error');
        if (!datos.formulario_apoyado) {
            errApoyo.textContent = 'Elija el formulario que apoya la pregunta.';
            errApoyo.classList.remove('hide');
            ok = false;
        }

        if (!ok) {
            toast('Revise los campos marcados antes de guardar.', 'error');
            $('.is-invalid', $('#edit-form'))?.focus();
            return;
        }

        // Mínimo 5 / máximo 10 preguntas activas por formulario
        const todas = await Api.preguntas();
        const despues = this.edicion.id ? todas.map((x) => (x._id === datos._id ? { ...x, ...datos } : x)) : [...todas, datos];
        if (!this.puedeCambiar(todas, despues)) return;

        try {
            const guardada = await conCarga($('#edit-submit'), () => Api.guardarPregunta(datos));
            toast(this.edicion.id ? 'Pregunta actualizada exitosamente.' : `Pregunta ${guardada.codigo} agregada exitosamente.`);
            this.edicion = null;
            Router.ir('#/admin/preguntas');
            setTimeout(() => this.pintarBanco(guardada._id), 60);
        } catch (err) {
            toast(err.message, 'error');
        }
    },

    /* ---------- Formularios ---------- */
    async formulariosVista() {
        await this.preparar('formularios');
        mostrarPanel('view-admin', 'ad-formularios');
        await this.pintarFormularios();
    },

    async pintarFormularios(resaltar = null) {
        this.catalogo = await Api.formularios({ incluirEliminados: true });
        this.formularios = this.catalogo.filter((f) => !f.eliminado);
        const preguntas = (await Api.preguntas()).filter((p) => p.activo);
        const borrador = await Api.borradorFormulario();

        // Solo se puede crear un formulario a la vez: con un borrador pendiente, únicamente se continúa
        $('#forms-header-action').innerHTML = borrador
            ? `<a href="#/admin/formularios/nuevo" class="btn-start"><i class="fa-solid fa-pen-ruler"></i> Continuar borrador DVUS-${esc(borrador.codigo || '???')}</a>`
            : '<a href="#/admin/formularios/nuevo" class="btn-start"><i class="fa-solid fa-circle-plus"></i> Agregar formulario</a>';

        const listas = borrador ? Wizard.preguntasCompletas(borrador) : 0;
        const tarjetaBorrador = borrador ? `
            <article class="form-admin-card is-draft">
                <div class="form-admin-top">
                    <span class="code-badge">DVUS-${esc(borrador.codigo || '???')}</span>
                    <span class="status-badge status-pending">Borrador</span>
                </div>
                <h3>${esc(borrador.nombre || 'Formulario sin nombre')}</h3>
                <p>${esc(borrador.descripcion || 'Sin descripción todavía.')}</p>
                <div class="draft-progress">
                    <span class="mini-progress"><i style="width:${Math.min(100, (listas / CONFIG.MIN_PREGUNTAS_FORMULARIO) * 100)}%"></i></span>
                    <span class="form-admin-meta">${listas} ${listas === 1 ? 'pregunta lista' : 'preguntas listas'} (mínimo ${CONFIG.MIN_PREGUNTAS_FORMULARIO}, máximo ${CONFIG.MAX_PREGUNTAS_FORMULARIO}). No aparece en la landing ni en las recomendaciones hasta completarlo. Termínelo o descártelo para poder agregar otro formulario.</span>
                </div>
                <div class="form-admin-actions">
                    <a href="#/admin/formularios/nuevo" class="btn-start"><i class="fa-solid fa-pen-ruler"></i> Continuar</a>
                    <button type="button" class="btn-danger-outline" data-discard-draft><i class="fa-regular fa-trash-can"></i> Descartar</button>
                </div>
            </article>` : '';

        $('#forms-admin').innerHTML = tarjetaBorrador + this.formularios.map((f) => {
            const n = preguntas.filter((p) => this.formularioDe(p) === f.codigo).length;
            return `
            <article class="form-admin-card ${f.activo ? '' : 'is-inactive'} ${resaltar === f.codigo ? 'is-new' : ''}">
                <div class="form-admin-top">
                    <span class="code-badge">DVUS-${esc(f.codigo)}</span>
                    <span class="status-badge ${f.activo ? 'status-active' : 'status-inactive'}">${f.activo ? 'Disponible' : 'No disponible'}</span>
                </div>
                <h3>${esc(f.nombre)}</h3>
                <p>${esc(f.descripcion)}</p>
                <span class="form-admin-meta ${f.activo && (n < CONFIG.MIN_PREGUNTAS_FORMULARIO || n > CONFIG.MAX_PREGUNTAS_FORMULARIO) ? 'is-warn-text' : ''}">${n} ${n === 1 ? 'pregunta activa lo apoya' : 'preguntas activas lo apoyan'}${n ? `: cada una vale ${fmtPct(Reglas.peso(n))}` : ''} (entre ${CONFIG.MIN_PREGUNTAS_FORMULARIO} y ${CONFIG.MAX_PREGUNTAS_FORMULARIO})</span>
                <div class="form-admin-actions">
                    <button type="button" class="btn-outline" data-edit-form="${f.codigo}"><i class="fa-solid fa-pen"></i> Editar</button>
                    <button type="button" class="btn-cancel" data-toggle-form="${f.codigo}">${f.activo ? 'Desactivar' : 'Activar'}</button>
                    <button type="button" class="icon-btn is-danger form-admin-delete" data-delete-form="${f.codigo}" aria-label="Eliminar formulario ${f.codigo}" title="Eliminar formulario"><i class="fa-regular fa-trash-can"></i></button>
                </div>
            </article>`;
        }).join('');
    },

    async editarFormulario(codigo) {
        const f = this.formularios.find((x) => x.codigo === codigo);
        if (!f) return;
        const guardado = await Modal.abrir({
            titulo: `Editar formulario ${f.codigo}`,
            html: `
                <div class="field">
                    <label for="mf-nombre">Nombre oficial</label>
                    <input id="mf-nombre" type="text" maxlength="100" value="${esc(f.nombre)}">
                </div>
                <div class="field">
                    <label for="mf-desc">Descripción (cuándo aplica)</label>
                    <textarea id="mf-desc" rows="4" maxlength="400">${esc(f.descripcion)}</textarea>
                </div>
                <p class="field-error hide" id="mf-error"></p>`,
            confirmar: 'Guardar cambios',
            alConfirmar: async () => {
                const nombre = $('#mf-nombre').value.trim();
                const descripcion = $('#mf-desc').value.trim();
                if (nombre.length < 3 || descripcion.length < 10) {
                    $('#mf-error').textContent = 'Complete el nombre y una descripción de al menos 10 caracteres.';
                    $('#mf-error').classList.remove('hide');
                    return false;
                }
                await Api.actualizarFormulario(codigo, { nombre, descripcion });
                return true;
            }
        });
        if (guardado) {
            toast(`Formulario ${codigo} actualizado.`);
            await this.pintarFormularios();
        }
    },

    async toggleFormulario(codigo) {
        const f = this.formularios.find((x) => x.codigo === codigo);
        if (!f) return;
        if (f.activo && this.formularios.filter((x) => x.activo).length === 1) {
            toast('Debe quedar al menos un formulario disponible para recomendar.', 'error');
            return;
        }
        if (!f.activo) {
            await this.reactivarFormulario(codigo);
            return;
        }

        // Preguntas activas que favorecen a este formulario (su mayor puntaje "sí")
        const relacionadas = (await Api.preguntas()).filter((p) => p.activo && this.formularioDe(p) === codigo);
        const n = relacionadas.length;
        const ok = await Modal.abrir({
            titulo: `¿Desactivar el formulario ${codigo}?`,
            texto: n
                ? `El sistema dejará de recomendarlo y también se desactivarán ${n === 1 ? 'la pregunta que lo favorece' : `las ${n} preguntas que lo favorecen`}. ${n === 1 ? 'Volverá a activarse' : 'Volverán a activarse'} cuando reactive el formulario.`
                : 'El sistema dejará de recomendarlo. Este formulario no tiene preguntas activas, por lo que el banco de preguntas no cambiará.',
            html: n
                ? `<ul class="modal-list">${relacionadas.map((p) => `<li><strong>${esc(p.codigo)}</strong><span>${esc(p.texto_pregunta)}</span></li>`).join('')}</ul>`
                : '',
            icono: 'fa-solid fa-triangle-exclamation',
            peligro: n > 0,
            confirmar: n ? 'Desactivar formulario y preguntas' : 'Desactivar formulario'
        });
        if (!ok) return;

        await Api.desactivarPreguntas(relacionadas.map((p) => p._id), codigo);
        await Api.actualizarFormulario(codigo, { activo: false });
        toast(n
            ? `Formulario ${codigo} desactivado junto con ${n} ${n === 1 ? 'pregunta' : 'preguntas'}.`
            : `Formulario ${codigo} desactivado.`);
        await this.pintarFormularios();
    },

    /** Reactiva el formulario y las preguntas que se desactivaron junto con él. */
    async reactivarFormulario(codigo) {
        const pendientes = await Api.preguntasDesactivadasPor(codigo);
        const n = pendientes.length;

        const { MIN_PREGUNTAS_FORMULARIO: MIN, MAX_PREGUNTAS_FORMULARIO: MAX } = CONFIG;
        const avisoMinimo = async () => {
            const k = Reglas.conteo(await Api.preguntas())[codigo] || 0;
            if (k < MIN) toast(`F-${codigo} tiene ${k} preguntas activas y necesita al menos ${MIN}. Agréguelas o actívelas desde el Banco de preguntas.`, 'info');
        };

        if (!n) {
            await Api.actualizarFormulario(codigo, { activo: true });
            toast(`Formulario ${codigo} activado.`);
            await avisoMinimo();
            await this.pintarFormularios();
            return;
        }

        // Respeta el máximo de 10 preguntas activas por formulario: entran por orden hasta llenar el cupo
        const activasDelFormulario = Reglas.conteo(await Api.preguntas())[codigo] || 0;
        const espacio = Math.max(0, MAX - activasDelFormulario);
        const caben = pendientes.slice(0, espacio);
        const noCaben = pendientes.slice(espacio);
        const limite = MAX;

        const texto = noCaben.length
            ? `Se reactivarán las preguntas que se desactivaron junto con él, pero cada formulario admite hasta ${MAX} preguntas activas y ${caben.length === 0 ? 'no queda espacio para ninguna' : `solo hay espacio para ${caben.length} de ${n}`}. Las que no caben quedarán inactivas.`
            : `También se ${n === 1 ? 'reactivará la pregunta que se desactivó' : `reactivarán las ${n} preguntas que se desactivaron`} junto con él.`;

        const filas = pendientes.map((p) => {
            const entra = caben.includes(p);
            return `<li class="${entra ? '' : 'is-muted'}"><strong>${esc(p.codigo)}</strong><span>${esc(p.texto_pregunta)}${entra ? '' : '<em>Quedará inactiva</em>'}</span></li>`;
        }).join('');

        const ok = await Modal.abrir({
            titulo: `¿Activar el formulario ${codigo}?`,
            texto,
            html: `<ul class="modal-list is-restore">${filas}</ul>`,
            icono: 'fa-solid fa-rotate-left',
            confirmar: caben.length ? 'Activar formulario y preguntas' : 'Activar solo el formulario'
        });
        if (!ok) return;

        try {
            await Api.reactivarPreguntas(caben.map((p) => p._id), codigo);
        } catch (err) {
            toast(err.message, 'error');
            return;
        }
        await Api.actualizarFormulario(codigo, { activo: true });
        if (noCaben.length) {
            toast(`Formulario ${codigo} activado con ${caben.length} de ${n} preguntas. ${noCaben.length} ${noCaben.length === 1 ? 'quedó inactiva' : 'quedaron inactivas'} por el límite de ${limite}.`, 'info');
        } else {
            toast(`Formulario ${codigo} activado junto con ${n} ${n === 1 ? 'pregunta' : 'preguntas'}.`);
        }
        await avisoMinimo();
        await this.pintarFormularios();
    },

    /**
     * Elimina el formulario junto con todas las preguntas que lo apoyan (activas o
     * inactivas). Es irreversible: se confirma escribiendo el código del formulario.
     */
    async eliminarFormulario(codigo) {
        const f = this.formularios.find((x) => x.codigo === codigo);
        if (!f) return;
        if (f.activo && this.formularios.filter((x) => x.activo).length === 1) {
            toast('Debe quedar al menos un formulario disponible para recomendar.', 'error');
            return;
        }

        const relacionadas = (await Api.preguntas()).filter((p) => p.formulario_apoyado === codigo);
        const n = relacionadas.length;
        const lista = n
            ? `<ul class="modal-list">${relacionadas.map((p) => `<li><strong>${esc(p.codigo)}</strong><span>${esc(p.texto_pregunta)}${p.activo ? '' : '<em>Inactiva</em>'}</span></li>`).join('')}</ul>`
            : '';

        const ok = await Modal.abrir({
            titulo: `¿Eliminar el formulario ${codigo}?`,
            texto: `"${f.nombre}" dejará de aparecer en la landing, en el catálogo y en las recomendaciones. ${n
                ? `También se ${n === 1 ? 'eliminará del banco la pregunta que lo apoya' : `eliminarán del banco las ${n} preguntas que lo apoyan`}.`
                : 'No tiene preguntas en el banco.'} Esta acción no se puede deshacer. Los cuestionarios ya finalizados conservan su resultado.`,
            html: `${lista}
                <div class="field confirm-field">
                    <label for="mf-confirmar">Escriba <strong>${esc(codigo)}</strong> para confirmar</label>
                    <input id="mf-confirmar" type="text" inputmode="numeric" maxlength="3" autocomplete="off">
                </div>
                <p class="field-error hide" id="mf-confirmar-error"></p>`,
            icono: 'fa-regular fa-trash-can',
            peligro: true,
            confirmar: n ? 'Eliminar formulario y preguntas' : 'Eliminar formulario',
            alConfirmar: async () => {
                const err = $('#mf-confirmar-error');
                if ($('#mf-confirmar').value.trim() !== codigo) {
                    err.textContent = `Escriba ${codigo} exactamente para confirmar la eliminación.`;
                    err.classList.remove('hide');
                    $('#mf-confirmar').focus();
                    return false;
                }
                try {
                    return await Api.eliminarFormulario(codigo);
                } catch (e) {
                    err.textContent = e.message;
                    err.classList.remove('hide');
                    return false;
                }
            }
        });
        if (!ok) return;

        const k = ok.preguntasEliminadas;
        toast(k
            ? `Formulario ${codigo} eliminado junto con ${k} ${k === 1 ? 'pregunta' : 'preguntas'}.`
            : `Formulario ${codigo} eliminado.`);
        await this.pintarFormularios();
    },

    /* ---------- Respuestas por docente ---------- */
    async respuestasVista() {
        await this.preparar('respuestas');
        mostrarPanel('view-admin', 'ad-respuestas');
        const f = this.respFiltro;
        const sel = $('#resp-form');
        sel.innerHTML = '<option value="">Formulario: Todos</option>' +
            this.formularios.map((x) => `<option value="${x.codigo}">Formulario: F-${x.codigo}</option>`).join('') +
            '<option value="empate">Formulario: Empates</option>';
        $('#resp-search').value = f.busqueda;
        $('#resp-estado').value = f.estado;
        sel.value = f.formulario;
        await this.pintarRespuestas();
    },

    /** Estado visible de un cuestionario para el administrador (según Decision.categoria). */
    estadoCuestionario(c) {
        const clave = Decision.categoria(c);
        const badges = {
            finalizado: '<span class="status-badge status-active">Finalizado</span>',
            en_curso: `<span class="status-badge status-progress" title="Sin terminar, con actividad en los últimos ${CONFIG.DIAS_ABANDONO} días">En curso</span>`,
            abandonado: `<span class="status-badge status-abandoned" title="Sin terminar y ${CONFIG.DIAS_ABANDONO} días o más sin actividad">Abandonado</span>`,
            descartado: '<span class="status-badge status-inactive" title="El docente lo eliminó; se conserva para estadísticas">Descartado</span>'
        };
        return { clave, html: badges[clave] };
    },

    etiquetaFormulario(c) {
        if (c.estado !== 'finalizado') return '<span class="form-chip is-muted">Sin resultado</span>';
        const r = Decision.resultado(c);
        if (r.sinResultado) return '<span class="form-chip is-tie">Sin recomendación</span>';
        if (r.empate) return `<span class="form-chip is-tie">Empate ${r.codigos.join(', ')}</span>`;
        const nombre = this.catalogo.find((x) => x.codigo === r.principal)?.nombre || '';
        return `<span class="form-chip">F-${r.principal} ${esc(nombre)}</span>`;
    },

    async pintarRespuestas() {
        const [usuarios, todos, activas] = await Promise.all([Api.usuarios(), Api.todosLosCuestionarios(), Api.preguntasActivas()]);
        const totalPreguntas = activas.length;
        const docentes = usuarios.filter((u) => u.rol === 'docente');
        const porDocente = new Map(docentes.map((d) => [d._id, []]));
        todos.forEach((c) => porDocente.get(c.usuario_id)?.push(c));

        // Estadísticas generales (sin filtros): base para la tasa de abandono del documento
        const delDocente = todos.filter((c) => porDocente.has(c.usuario_id));
        const st = Decision.estadisticas(delDocente);
        const conActividad = [...porDocente.values()].filter((l) => l.length).length;
        const plural = (n, uno, varios) => `${n === 1 ? uno : varios}`;
        $('#resp-stats').innerHTML = `
            <span class="stat-chip"><strong>${conActividad}</strong> de ${docentes.length} docentes con respuestas</span>
            <span class="stat-chip"><strong>${st.finalizado}</strong> ${plural(st.finalizado, 'finalizado', 'finalizados')}</span>
            <span class="stat-chip" title="Sin terminar, con actividad en los últimos ${CONFIG.DIAS_ABANDONO} días. No cuentan en la tasa de abandono."><strong>${st.en_curso}</strong> en curso</span>
            <span class="stat-chip" title="Sin terminar y ${CONFIG.DIAS_ABANDONO} días o más sin actividad"><strong>${st.abandonado}</strong> ${plural(st.abandonado, 'abandonado', 'abandonados')}</span>
            <span class="stat-chip" title="Eliminados por el docente"><strong>${st.descartado}</strong> ${plural(st.descartado, 'descartado', 'descartados')}</span>
            <span class="stat-chip is-accent" title="(Abandonados + descartados) / (finalizados + abandonados + descartados). Los cuestionarios en curso no se cuentan."><strong>${st.tasa}%</strong> tasa de abandono</span>`;

        // Filtros
        const f = this.respFiltro;
        const q = f.busqueda.trim().toLowerCase();
        const sinFiltros = !q && !f.estado && !f.formulario;
        const pasaFiltros = (c) => {
            if (f.estado && this.estadoCuestionario(c).clave !== f.estado) return false;
            if (f.formulario) {
                if (c.estado !== 'finalizado') return false;
                const r = Decision.resultado(c);
                if (f.formulario === 'empate' ? !r.empate : !r.codigos.includes(f.formulario)) return false;
            }
            return true;
        };

        const ultimaActividad = (lista) => lista.reduce((m, c) => Math.max(m, new Date(Decision.actividad(c)).getTime()), 0);

        const tarjetas = docentes.map((d) => {
            const propios = porDocente.get(d._id);
            const coincideDocente = !q || d.nombre.toLowerCase().includes(q) || d.correo_institucional.includes(q);
            const lista = propios.filter((c) => pasaFiltros(c) && (coincideDocente || c.titulo_trabajo.toLowerCase().includes(q)));
            return { d, propios, lista, coincideDocente };
        })
            // Se muestra si tiene cuestionarios que pasan los filtros; sin filtros (o buscando
            // solo por su nombre) también aparecen los docentes que aún no responden
            .filter((t) => t.lista.length > 0 || sinFiltros || (q && t.coincideDocente && !f.estado && !f.formulario))
            .sort((a, b) => (ultimaActividad(b.propios) - ultimaActividad(a.propios)) || a.d.nombre.localeCompare(b.d.nombre));

        if (!tarjetas.length) {
            $('#resp-users').innerHTML = `<div class="table-card"><p class="no-results">${docentes.length ? 'No hay respuestas que coincidan con la búsqueda o los filtros.' : 'Aún no hay docentes registrados.'}</p></div>`;
            return;
        }

        $('#resp-users').innerHTML = tarjetas.map(({ d, propios, lista }, i) => {
            const n = Decision.estadisticas(propios);
            const ultima = ultimaActividad(propios);
            const abierta = this.respAbiertas.has(d._id) || (!!q && lista.length > 0);
            const filas = lista.map((c) => {
                const est = this.estadoCuestionario(c);
                const final = c.estado === 'finalizado';
                const pct = final ? Decision.resultado(c) : null;
                const fecha = final ? c.fecha_respuesta : Decision.actividad(c);
                return `
                <details class="resp-item" data-cuestionario="${c._id}">
                    <summary class="resp-row">
                        <span class="row-main">
                            <span class="row-title">${esc(c.titulo_trabajo)}</span>
                            <span class="row-meta">
                                <span>${final ? haceCuanto(fecha) : `Última respuesta: ${haceCuanto(fecha).toLowerCase()}`} — ${fechaCorta(fecha)}</span>
                                <span>${c.respuestas.length} de ${final ? c.respuestas.length : totalPreguntas} respondidas</span>
                            </span>
                        </span>
                        <span class="resp-status">${est.html}</span>
                        <span class="form-chip-cell">${this.etiquetaFormulario(c)}</span>
                        <span class="pct-block">${final
                            ? `<strong>${pct.sinResultado ? '—' : fmtPct(pct.pct)}</strong><span>coincidencia</span>`
                            : `<strong class="is-partial">${c.respuestas.length}/${totalPreguntas}</strong><span>avance</span>`}</span>
                        <i class="fa-solid fa-chevron-down" aria-hidden="true"></i>
                    </summary>
                    <div class="resp-detail"></div>
                </details>`;
            }).join('');

            return `
            <details class="resp-user" data-user="${d._id}" ${abierta ? 'open' : ''} style="animation-delay:${i * 30}ms">
                <summary class="resp-user-head">
                    <span class="cell-user">
                        <span class="avatar-circle">${esc(iniciales(d.nombre))}</span>
                        <span>${esc(d.nombre)}<small>${esc(d.correo_institucional)}</small></span>
                    </span>
                    <span class="resp-counts">
                        ${n.finalizado ? `<span class="count-pill">${n.finalizado} ${n.finalizado === 1 ? 'finalizado' : 'finalizados'}</span>` : ''}
                        ${n.en_curso ? `<span class="count-pill is-progress">${n.en_curso} en curso</span>` : ''}
                        ${n.abandonado ? `<span class="count-pill is-abandoned">${n.abandonado} ${n.abandonado === 1 ? 'abandonado' : 'abandonados'}</span>` : ''}
                        ${n.descartado ? `<span class="count-pill is-muted">${n.descartado} ${n.descartado === 1 ? 'descartado' : 'descartados'}</span>` : ''}
                        ${propios.length ? '' : '<span class="count-pill is-muted">Sin cuestionarios</span>'}
                    </span>
                    <span class="resp-last">${ultima ? `Última actividad: ${haceCuanto(new Date(ultima).toISOString()).toLowerCase()}` : ''}</span>
                    <i class="fa-solid fa-chevron-down" aria-hidden="true"></i>
                </summary>
                <div class="resp-user-body">
                    ${lista.length ? `
                    <div class="resp-table-head" aria-hidden="true">
                        <span>Trabajo</span><span>Estado</span><span>Formulario recomendado</span><span>Resultado</span><span></span>
                    </div>
                    ${filas}` : `<p class="no-results">${propios.length ? 'Ningún cuestionario de este docente coincide con los filtros.' : 'Este docente aún no ha respondido ningún cuestionario.'}</p>`}
                </div>
            </details>`;
        }).join('');
    },

    /** Detalle de un cuestionario: comparación por formulario y respuestas (se dibuja al abrirlo). */
    async pintarDetalleRespuesta(item) {
        const cont = $('.resp-detail', item);
        const c = (await Api.todosLosCuestionarios()).find((x) => x._id === item.dataset.cuestionario);
        if (!c) return;
        const final = c.estado === 'finalizado';
        const si = c.respuestas.filter((x) => Decision.clave(x.respuesta) === 'si').length;
        cont.innerHTML = `
            <div class="resp-detail-col">
                <p class="resp-detail-title">${final ? 'Comparación entre formularios' : 'Resultado parcial (cuestionario sin finalizar)'}</p>
                ${final && Decision.resultado(c).empate ? `<div class="tie-alert"><i class="fa-solid fa-triangle-exclamation"></i><p>${esc(Decision.textoEmpate(Decision.resultado(c).codigos, Decision.resultado(c).pct))}</p></div>` : ''}
                <div class="bars"></div>
                ${c.eliminado && c.fecha_eliminacion ? `<p class="detail-footnote">El docente lo descartó el ${fechaLarga(c.fecha_eliminacion)}. Se conserva para las estadísticas de abandono.</p>` : ''}
            </div>
            <div class="resp-detail-col">
                <p class="resp-detail-title">Respuestas <span class="answers-count">${c.respuestas.length} preguntas, ${si} afirmativas</span></p>
                ${c.respuestas.length
                    ? `<ol class="answers-list">${c.respuestas.map((x) => {
                        const esSi = Decision.clave(x.respuesta) === 'si';
                        return `<li><span class="ans-code">${esc(x.pregunta_codigo)}</span><span>${esc(x.texto_pregunta)}</span><span class="ans-val ${esSi ? 'ans-si' : 'ans-no'}">${esSi ? 'Sí' : 'No'}</span></li>`;
                    }).join('')}</ol>`
                    : '<p class="dash-empty">Sin respuestas registradas.</p>'}
            </div>`;
        renderBarras($('.bars', cont), c, this.catalogo);
        cont.dataset.listo = '1';
    },

    /* ---------- Usuarios ---------- */
    async usuariosVista() {
        await this.preparar('usuarios');
        mostrarPanel('view-admin', 'ad-usuarios');
        $('#users-search').value = this.usuariosFiltro.busqueda;
        $('#users-role').value = this.usuariosFiltro.rol;
        await this.pintarUsuarios();
    },

    async pintarUsuarios() {
        const f = this.usuariosFiltro;
        const q = f.busqueda.trim().toLowerCase();
        const lista = (await Api.usuarios())
            .filter((u) => (!f.rol || u.rol === f.rol) && (!q || u.nombre.toLowerCase().includes(q) || u.correo_institucional.includes(q)))
            .sort((a, b) => a.nombre.localeCompare(b.nombre));

        $('#users-rows').innerHTML = lista.length ? lista.map((u, i) => {
            const bloqueado = u.bloqueado_hasta && new Date(u.bloqueado_hasta) > new Date();
            const yo = u._id === Sesion.usuario._id;
            const estado = !u.activo
                ? '<span class="status-badge status-inactive">Deshabilitado</span>'
                : bloqueado
                    ? '<span class="status-badge status-blocked">Bloqueado</span>'
                    : '<span class="status-badge status-active">Activo</span>';
            return `
            <tr class="${u.activo ? '' : 'is-inactive'}" style="animation-delay:${i * 25}ms">
                <td>
                    <div class="cell-user">
                        <span class="avatar-circle">${esc(iniciales(u.nombre))}</span>
                        <span>${esc(u.nombre)}${yo ? ' (usted)' : ''}<small>${esc(u.correo_institucional)}</small></span>
                    </div>
                </td>
                <td><span class="form-chip">${u.rol === 'docente' ? 'Docente' : 'Administrador'}</span></td>
                <td>${estado}</td>
                <td class="col-date">${fechaCorta(u.fecha_registro)}</td>
                <td class="col-actions">
                    ${bloqueado ? `<button type="button" class="icon-btn" data-unlock="${u._id}" title="Desbloquear cuenta" aria-label="Desbloquear ${esc(u.nombre)}"><i class="fa-solid fa-lock-open"></i></button>` : ''}
                    ${yo ? '' : `<button type="button" class="icon-btn ${u.activo ? 'is-on' : ''}" data-toggle-user="${u._id}" title="${u.activo ? 'Deshabilitar' : 'Habilitar'} cuenta" aria-label="${u.activo ? 'Deshabilitar' : 'Habilitar'} ${esc(u.nombre)}"><i class="fa-solid ${u.activo ? 'fa-toggle-on' : 'fa-toggle-off'}"></i></button>`}
                </td>
            </tr>`;
        }).join('') : '<tr><td colspan="5" class="no-results">No hay usuarios que coincidan con la búsqueda.</td></tr>';
    },

    async toggleUsuario(id) {
        const u = (await Api.usuarios()).find((x) => x._id === id);
        if (!u) return;
        if (u.activo) {
            const ok = await Modal.abrir({
                titulo: `¿Deshabilitar a ${u.nombre}?`,
                texto: 'La persona no podrá iniciar sesión hasta que vuelva a habilitar su cuenta. Su historial se conserva.',
                icono: 'fa-solid fa-user-slash',
                peligro: true,
                confirmar: 'Deshabilitar cuenta'
            });
            if (!ok) return;
        }
        await Api.actualizarUsuario(id, { activo: !u.activo });
        toast(`Cuenta ${u.activo ? 'deshabilitada' : 'habilitada'}.`);
        await this.pintarUsuarios();
    },

    async desbloquear(id) {
        await Api.actualizarUsuario(id, { intentos_fallidos: 0, bloqueado_hasta: null });
        toast('Cuenta desbloqueada.');
        await this.pintarUsuarios();
    },

    init() {
        let t;
        $('#bank-search').addEventListener('input', (e) => {
            clearTimeout(t);
            t = setTimeout(() => { this.banco.busqueda = e.target.value; this.banco.pagina = 1; this.pintarBanco(); }, 180);
        });
        $('#bank-status').addEventListener('change', (e) => { this.banco.estado = e.target.value; this.banco.pagina = 1; this.pintarBanco(); });

        $('#users-search').addEventListener('input', (e) => {
            clearTimeout(t);
            t = setTimeout(() => { this.usuariosFiltro.busqueda = e.target.value; this.pintarUsuarios(); }, 180);
        });
        $('#users-role').addEventListener('change', (e) => { this.usuariosFiltro.rol = e.target.value; this.pintarUsuarios(); });

        // Respuestas: filtros
        let tr;
        $('#resp-search').addEventListener('input', (e) => {
            clearTimeout(tr);
            tr = setTimeout(() => { this.respFiltro.busqueda = e.target.value; this.pintarRespuestas(); }, 200);
        });
        $('#resp-estado').addEventListener('change', (e) => { this.respFiltro.estado = e.target.value; this.pintarRespuestas(); });
        $('#resp-form').addEventListener('change', (e) => { this.respFiltro.formulario = e.target.value; this.pintarRespuestas(); });

        // Respuestas: abrir/cerrar tarjetas (el evento "toggle" no burbujea, se escucha en captura)
        $('#resp-users').addEventListener('toggle', (e) => {
            const el = e.target;
            if (el.classList.contains('resp-user')) {
                if (el.open) this.respAbiertas.add(el.dataset.user); else this.respAbiertas.delete(el.dataset.user);
            } else if (el.classList.contains('resp-item') && el.open && !$('.resp-detail', el).dataset.listo) {
                this.pintarDetalleRespuesta(el);
            }
        }, true);

        $('#view-admin').addEventListener('click', (e) => {
            const el = e.target.closest('[data-toggle-q],[data-delete-q],[data-edit-form],[data-toggle-form],[data-delete-form],[data-toggle-user],[data-unlock]');
            if (!el) return;
            const d = el.dataset;
            if (d.toggleQ) this.togglePregunta(d.toggleQ);
            else if (d.deleteQ) this.eliminarPregunta(d.deleteQ);
            else if (d.editForm) this.editarFormulario(d.editForm);
            else if (d.toggleForm) this.toggleFormulario(d.toggleForm);
            else if (d.deleteForm) this.eliminarFormulario(d.deleteForm);
            else if (d.toggleUser) this.toggleUsuario(d.toggleUser);
            else if (d.unlock) this.desbloquear(d.unlock);
        });

        $('#edit-form').addEventListener('submit', (e) => { e.preventDefault(); this.guardarEdicion(); });
        $('#edit-activo').addEventListener('change', (e) => {
            $('#edit-activo-text').textContent = e.target.checked ? 'Activa' : 'Inactiva';
            this.actualizarInfoApoyo();
        });
        // Formulario que apoya (radio: marcar uno desmarca el anterior) y respuesta sí/no
        $('#edit-apoyo').addEventListener('change', () => this.actualizarInfoApoyo());
        $$('input[name="edit-respuesta"]').forEach((r) => r.addEventListener('change', () => this.actualizarInfoApoyo()));
        $('#edit-texto').addEventListener('input', (e) => {
            if (e.target.value.trim().length >= 10) { e.target.classList.remove('is-invalid'); $('#edit-texto-error').classList.add('hide'); }
        });
    }
};

/* =====================================================================
   7e. ASISTENTE "NUEVO FORMULARIO" (administrador)
   ---------------------------------------------------------------------
   Un formulario nuevo solo se publica después de definir entre 5 y 10
   preguntas (todas lo apoyan al crearlo). Mientras tanto vive como borrador
   (Api.borradorFormulario) y no se puede empezar otro.
   Pasos: 0 = datos, 1 = preguntas, 2 = revisar.
   ===================================================================== */
const Wizard = {
    borrador: null,
    preguntasBanco: [],     // para evitar preguntas repetidas
    tGuardado: null,
    PASOS: ['Datos', 'Preguntas', 'Revisar'],

    get MIN() { return CONFIG.MIN_PREGUNTAS_FORMULARIO; },
    get MAX() { return CONFIG.MAX_PREGUNTAS_FORMULARIO; },

    nuevaPregunta() {
        return { texto_pregunta: '', respuesta_apoyo: 'sí' }; // por defecto apoya con "sí"
    },

    nuevoBorrador(codigo) {
        return {
            codigo,
            nombre: '',
            descripcion: '',
            preguntas: Array.from({ length: this.MIN }, () => this.nuevaPregunta()),
            paso: 0,
            paso_max: 0,
            fecha_creacion: new Date().toISOString()
        };
    },

    normalizarTexto(t) {
        return String(t || '').trim().replace(/\s+/g, ' ').toLowerCase();
    },

    textoValido(t) {
        const s = String(t || '').trim();
        return s.length >= 10 && /\?\s*$/.test(s);
    },

    preguntasCompletas(b) {
        return (b?.preguntas || []).filter((q) => this.textoValido(q.texto_pregunta)).length;
    },

    /* ---------- Vista ---------- */
    async vista() {
        await Admin.preparar('formularios');
        mostrarPanel('view-admin', 'ad-nuevo-form');
        this.preguntasBanco = await Api.preguntas();
        const existente = await Api.borradorFormulario();
        this.borrador = existente || this.nuevoBorrador(await Api.siguienteCodigoFormulario());
        while (this.borrador.preguntas.length < this.MIN) this.borrador.preguntas.push(this.nuevaPregunta());
        this.borrador.paso = Math.min(this.borrador.paso || 0, 2);
        this.borrador.paso_max = Math.min(Math.max(this.borrador.paso_max || 0, this.borrador.paso), 2);
        $('#wz-title').textContent = existente ? `Continuar formulario DVUS-${this.borrador.codigo}` : 'Nuevo formulario';
        this.pintar();
    },

    pintar(direccion = null) {
        const b = this.borrador;
        const paso = b.paso;

        $('#wz-steps').innerHTML = this.PASOS.map((nombre, i) => {
            const hecho = i !== paso && i <= b.paso_max && this.pasoCompleto(i);
            const estado = i === paso ? 'is-current' : hecho ? 'is-done' : '';
            return `<li class="wz-step ${estado}">
                <button type="button" data-wz-step="${i}" ${i <= b.paso_max ? '' : 'disabled'} ${i === paso ? 'aria-current="step"' : ''}>
                    <span class="wz-num">${hecho ? '<i class="fa-solid fa-check"></i>' : i + 1}</span>
                    <span class="wz-label">${nombre}</span>
                </button>
            </li>`;
        }).join('');

        const body = $('#wz-body');
        body.innerHTML = paso === 0 ? this.htmlDatos() : paso === 1 ? this.htmlPreguntas() : this.htmlRevision();
        if (direccion) {
            body.classList.remove('slide-next', 'slide-prev');
            void body.offsetWidth;
            body.classList.add(direccion === 'next' ? 'slide-next' : 'slide-prev');
        }

        $('#wz-prev').classList.toggle('hide', paso === 0);
        $('#wz-next').innerHTML = paso === 2
            ? '<i class="fa-solid fa-circle-check"></i> Crear formulario'
            : paso === 1 ? 'Revisar' : 'Siguiente';
        if (direccion) setTimeout(() => $('#wz-body input:not([readonly]):not([type="radio"]), #wz-body textarea')?.focus(), 60);
    },

    pasoCompleto(i) {
        const b = this.borrador;
        if (i === 0) return /^\d{3}$/.test(b.codigo) && b.nombre.trim().length >= 3 && b.descripcion.trim().length >= 10;
        if (i === 1) {
            const n = b.preguntas.length;
            return n >= this.MIN && n <= this.MAX && b.preguntas.every((q) => this.textoValido(q.texto_pregunta));
        }
        return false;
    },

    htmlDatos() {
        const b = this.borrador;
        return `
        <section class="form-section">
            <h2 class="form-section-title">Datos del formulario</h2>
            <p class="page-sub">Así aparecerá en la landing, en el catálogo y en las recomendaciones de los docentes.</p>
            <div class="fields-row">
                <div class="field field-sm">
                    <label for="wz-codigo" class="obligatorio">Código</label>
                    <input id="wz-codigo" type="text" inputmode="numeric" maxlength="3" value="${esc(b.codigo)}" placeholder="005">
                </div>
            </div>
            <div class="field">
                <label for="wz-nombre" class="obligatorio">Nombre oficial</label>
                <input id="wz-nombre" type="text" maxlength="100" value="${esc(b.nombre)}" placeholder="Ej: Emprendimiento e Innovación Social">
            </div>
            <div class="field">
                <label for="wz-desc" class="obligatorio">Descripción (cuándo aplica)</label>
                <textarea id="wz-desc" rows="4" maxlength="400" placeholder="Explique en una o dos oraciones qué tipo de actividad se registra con este formulario.">${esc(b.descripcion)}</textarea>
            </div>
            <p class="field-error hide" id="wz-error"></p>
        </section>`;
    },

    htmlPreguntas() {
        const b = this.borrador;
        const n = b.preguntas.length;
        const tarjetas = b.preguntas.map((q, i) => `
            <article class="wz-q" data-i="${i}">
                <div class="wz-q-head">
                    <span class="review-num">${i + 1}</span>
                    <span class="wz-q-title">Pregunta ${i + 1}</span>
                    <button type="button" class="icon-btn is-danger" data-wz-quitar="${i}" ${n <= this.MIN ? 'disabled' : ''} title="${n <= this.MIN ? `Se necesitan al menos ${this.MIN} preguntas` : 'Quitar pregunta'}" aria-label="Quitar pregunta ${i + 1}"><i class="fa-regular fa-trash-can"></i></button>
                </div>
                <textarea class="wz-texto" rows="2" maxlength="300" placeholder="¿La actividad …?" aria-label="Texto de la pregunta ${i + 1}">${esc(q.texto_pregunta)}</textarea>
                <p class="field-error hide" data-wz-error="${i}"></p>
                <div class="apoyo-respuesta">
                    <span class="field-label">Apoya a F-${esc(b.codigo)} cuando el docente responde</span>
                    <div class="segmented" role="radiogroup" aria-label="Respuesta que apoya, pregunta ${i + 1}">
                        <label><input type="radio" name="wz-resp-${i}" value="sí" ${q.respuesta_apoyo !== 'no' ? 'checked' : ''}><span><i class="fa-solid fa-check"></i> Sí</span></label>
                        <label><input type="radio" name="wz-resp-${i}" value="no" ${q.respuesta_apoyo === 'no' ? 'checked' : ''}><span><i class="fa-solid fa-xmark"></i> No</span></label>
                    </div>
                </div>
            </article>`).join('');
        return `
        <section class="form-section">
            <h2 class="form-section-title">Preguntas del formulario</h2>
            <p class="page-sub">Escriba entre ${this.MIN} y ${this.MAX} preguntas que identifiquen al formulario F-${esc(b.codigo)}. Todas lo apoyan y se reparten su 100 %: con ${n} preguntas, cada una vale ${fmtPct(Reglas.peso(n))}. Después de crearlo podrá moverlas a otro formulario desde el Banco de preguntas.</p>
            <div class="wz-qs" id="wz-qs">${tarjetas}</div>
            <div class="wz-add-row">
                <button type="button" class="btn-outline" id="wz-add" ${n >= this.MAX ? 'disabled' : ''}><i class="fa-solid fa-plus"></i> Agregar pregunta</button>
                <span class="form-admin-meta">${n} de ${this.MAX} preguntas como máximo</span>
            </div>
        </section>`;
    },

    htmlRevision() {
        const b = this.borrador;
        const n = b.preguntas.length;
        const activas = this.preguntasBanco.filter((p) => p.activo).length;
        const filas = b.preguntas.map((q, i) => `
            <li>
                <span class="review-num">${i + 1}</span>
                <div>
                    <p>${esc(q.texto_pregunta)}</p>
                    <div class="review-chips"><span class="form-chip">Apoya a F-${esc(b.codigo)} si responde ${q.respuesta_apoyo === 'no' ? '"no"' : '"sí"'}</span><span class="form-chip is-muted">Vale ${fmtPct(Reglas.peso(n))}</span></div>
                </div>
            </li>`).join('');
        return `
        <section class="form-section">
            <h2 class="form-section-title">Revisar y crear</h2>
            <article class="review-form">
                <span class="code-badge">DVUS-${esc(b.codigo)}</span>
                <h3>${esc(b.nombre)}</h3>
                <p>${esc(b.descripcion)}</p>
            </article>
            <ol class="review-questions">${filas}</ol>
            <div class="tie-alert info-alert">
                <i class="fa-solid fa-circle-info"></i>
                <p>Al crearlo, el formulario aparecerá en la landing, en el catálogo y en las recomendaciones, y sus ${n} preguntas se agregarán al cuestionario de los docentes (de ${activas} a ${activas + n} preguntas activas).</p>
            </div>
        </section>`;
    },

    /* ---------- Lectura y validación ---------- */
    leerPaso() {
        const b = this.borrador;
        if (b.paso === 0) {
            b.codigo = $('#wz-codigo').value.trim();
            b.nombre = $('#wz-nombre').value;
            b.descripcion = $('#wz-desc').value;
        } else if (b.paso === 1) {
            $$('#wz-qs .wz-q').forEach((card) => {
                const i = Number(card.dataset.i);
                b.preguntas[i] = {
                    texto_pregunta: $('.wz-texto', card).value,
                    respuesta_apoyo: $(`input[name="wz-resp-${i}"]:checked`, card)?.value === 'no' ? 'no' : 'sí'
                };
            });
        }
    },

    async validarPaso() {
        const b = this.borrador;
        if (b.paso === 0) {
            const errores = [];
            const codigo = $('#wz-codigo'); const nombre = $('#wz-nombre'); const desc = $('#wz-desc');
            [codigo, nombre, desc].forEach((x) => x.classList.remove('is-invalid'));
            // El código de un formulario eliminado queda reservado (los resultados históricos lo usan); el nombre no
            const todos = await Api.formularios({ incluirEliminados: true });
            const existentes = todos.filter((f) => !f.eliminado);
            const mismoCodigo = todos.find((f) => f.codigo === b.codigo);
            if (!/^\d{3}$/.test(b.codigo)) { codigo.classList.add('is-invalid'); errores.push('El código debe tener 3 dígitos, por ejemplo 005.'); }
            else if (mismoCodigo) {
                codigo.classList.add('is-invalid');
                errores.push(mismoCodigo.eliminado
                    ? `El código ${b.codigo} perteneció a un formulario eliminado y no se puede reutilizar.`
                    : `Ya existe un formulario con el código ${b.codigo}.`);
            }
            if (b.nombre.trim().length < 3) { nombre.classList.add('is-invalid'); errores.push('Escriba el nombre oficial del formulario.'); }
            else if (existentes.some((f) => f.nombre.trim().toLowerCase() === b.nombre.trim().toLowerCase())) { nombre.classList.add('is-invalid'); errores.push('Ya existe un formulario con ese nombre.'); }
            if (b.descripcion.trim().length < 10) { desc.classList.add('is-invalid'); errores.push('Escriba una descripción de al menos 10 caracteres.'); }
            const err = $('#wz-error');
            err.textContent = errores.join(' ');
            err.classList.toggle('hide', !errores.length);
            return !errores.length;
        }
        if (b.paso !== 1) return true;

        let ok = true;
        const banco = new Set(this.preguntasBanco.map((p) => this.normalizarTexto(p.texto_pregunta)));
        b.preguntas.forEach((q, i) => {
            const t = this.normalizarTexto(q.texto_pregunta);
            let msg = '';
            if (t.length < 10) msg = t ? 'La pregunta es demasiado corta. Escríbala completa para que el docente la entienda.' : 'Escriba el texto de la pregunta.';
            else if (!/\?\s*$/.test(t)) msg = 'Redacte el texto como pregunta cerrada (sí/no) terminada en "?".';
            else if (banco.has(t)) msg = 'Ya existe una pregunta igual en el banco.';
            else if (b.preguntas.some((o, j) => j < i && this.normalizarTexto(o.texto_pregunta) === t)) msg = 'Esta pregunta está repetida en este formulario.';
            const card = $(`#wz-qs .wz-q[data-i="${i}"]`);
            $('.wz-texto', card).classList.toggle('is-invalid', !!msg);
            const err = $(`[data-wz-error="${i}"]`, card);
            err.textContent = msg;
            err.classList.toggle('hide', !msg);
            if (msg) ok = false;
        });
        if (!ok) $('#wz-body .is-invalid')?.focus();
        return ok;
    },

    agregarPregunta() {
        this.leerPaso();
        if (this.borrador.preguntas.length >= this.MAX) return;
        this.borrador.preguntas.push(this.nuevaPregunta());
        this.guardar();
        this.pintar();
        const textos = $$('#wz-qs .wz-texto');
        textos[textos.length - 1]?.focus();
    },

    quitarPregunta(i) {
        this.leerPaso();
        if (this.borrador.preguntas.length <= this.MIN) return;
        this.borrador.preguntas.splice(i, 1);
        this.guardar();
        this.pintar();
    },

    async guardar() {
        clearTimeout(this.tGuardado);
        await Api.guardarBorradorFormulario(this.borrador);
    },

    autoguardar() {
        clearTimeout(this.tGuardado);
        this.tGuardado = setTimeout(() => { this.leerPaso(); this.guardar(); }, 400);
    },

    /* ---------- Navegación ---------- */
    async siguiente() {
        this.leerPaso();
        const b = this.borrador;
        if (!(await this.validarPaso())) {
            toast('Revise los campos marcados para continuar.', 'error');
            return;
        }
        if (b.paso === 2) { await this.crear(); return; }
        b.paso++;
        b.paso_max = Math.max(b.paso_max, b.paso);
        await this.guardar();
        this.pintar('next');
    },

    async anterior() {
        this.leerPaso();
        if (this.borrador.paso === 0) return;
        this.borrador.paso--;
        await this.guardar();
        this.pintar('prev');
    },

    async irA(i) {
        const b = this.borrador;
        if (i === b.paso || i > b.paso_max) return;
        this.leerPaso();
        if (i > b.paso && !(await this.validarPaso())) {
            toast('Revise los campos marcados para continuar.', 'error');
            return;
        }
        const dir = i > b.paso ? 'next' : 'prev';
        b.paso = i;
        await this.guardar();
        this.pintar(dir);
    },

    async crear() {
        const b = this.borrador;
        for (let i = 0; i < 2; i++) {
            if (!this.pasoCompleto(i)) {
                b.paso = i;
                this.pintar('prev');
                await this.validarPaso();
                toast(`Complete el paso "${this.PASOS[i]}" antes de crear el formulario.`, 'error');
                return;
            }
        }
        try {
            const creado = await conCarga($('#wz-next'), () => Api.crearFormulario(b));
            this.borrador = null;
            toast(`Formulario ${creado.codigo} creado con ${b.preguntas.length} preguntas.`);
            Router.ir('#/admin/formularios');
            setTimeout(() => Admin.pintarFormularios(creado.codigo), 80);
        } catch (err) {
            toast(err.message, 'error');
            if (err.codigo === 'DUPLICADO' || err.codigo === 'CODIGO') { b.paso = 0; this.pintar('prev'); }
        }
    },

    async salir() {
        this.leerPaso();
        await this.guardar();
        toast('Borrador guardado. Puede continuarlo desde Formularios.', 'info');
        Router.ir('#/admin/formularios');
    },

    async descartar() {
        const ok = await Modal.abrir({
            titulo: '¿Descartar el borrador?',
            texto: 'Se perderán los datos y las preguntas que haya escrito para este formulario. Después podrá agregar otro formulario desde cero.',
            icono: 'fa-regular fa-trash-can',
            peligro: true,
            confirmar: 'Descartar borrador'
        });
        if (!ok) return false;
        clearTimeout(this.tGuardado);
        await Api.descartarBorradorFormulario();
        this.borrador = null;
        toast('Borrador descartado.');
        return true;
    },

    init() {
        $('#wz-form').addEventListener('submit', (e) => { e.preventDefault(); this.siguiente(); });
        $('#wz-prev').addEventListener('click', () => this.anterior());
        $('#wz-save').addEventListener('click', () => this.salir());
        $('#wz-discard').addEventListener('click', async () => {
            if (await this.descartar()) Router.ir('#/admin/formularios');
        });
        $('#wz-steps').addEventListener('click', (e) => {
            const b = e.target.closest('[data-wz-step]');
            if (b && !b.disabled) this.irA(Number(b.dataset.wzStep));
        });
        // Agregar / quitar preguntas
        $('#wz-body').addEventListener('click', (e) => {
            if (e.target.closest('#wz-add')) { this.agregarPregunta(); return; }
            const quitar = e.target.closest('[data-wz-quitar]');
            if (quitar && !quitar.disabled) this.quitarPregunta(Number(quitar.dataset.wzQuitar));
        });
        // Autoguardado del borrador mientras se escribe o se cambia la respuesta
        const alEditar = (e) => {
            if (!this.borrador) return;
            if (e.target.classList.contains('is-invalid')) e.target.classList.remove('is-invalid');
            // Al corregir una pregunta se oculta su mensaje de error
            if (e.target.classList.contains('wz-texto')) $('.field-error', e.target.closest('.wz-q'))?.classList.add('hide');
            this.autoguardar();
        };
        $('#wz-body').addEventListener('input', alEditar);
        $('#wz-body').addEventListener('change', alEditar);
        // Descartar desde la tarjeta del borrador en Formularios
        $('#forms-admin').addEventListener('click', async (e) => {
            if (!e.target.closest('[data-discard-draft]')) return;
            if (await this.descartar()) Admin.pintarFormularios();
        });
    }
};

/* =====================================================================
   ARRANQUE
   ===================================================================== */
function registrarRutas() {
    Router.agregar(/^\/$/, () => vistaLanding());
    Router.agregar(/^\/roles$/, async () => {
        const u = await Sesion.cargar();
        if (u) return Router.ir(u.rol === 'docente' ? '#/docente/inicio' : '#/admin/preguntas');
        mostrarVista('view-roles');
    });
    Router.agregar(/^\/login\/(docente|administrador)$/, (rol) => Auth.vistaLogin(rol));
    Router.agregar(/^\/registro$/, () => Auth.vistaRegistro());

    Router.agregar(/^\/docente\/?(?:inicio)?$/, () => Docente.inicio(), { rol: 'docente' });
    Router.agregar(/^\/docente\/cuestionario$/, () => Docente.cuestionario(), { rol: 'docente' });
    Router.agregar(/^\/docente\/cuestionario\/preguntas$/, () => Docente.preguntasVista(), { rol: 'docente' });
    Router.agregar(/^\/docente\/cuestionario\/resultado\/([a-f0-9]+)$/, (id) => Docente.resultado(id), { rol: 'docente' });
    Router.agregar(/^\/docente\/recomendaciones$/, () => Docente.recomendaciones(), { rol: 'docente' });
    Router.agregar(/^\/docente\/recomendaciones\/([a-f0-9]+)$/, (id) => Docente.detalle(id), { rol: 'docente' });

    Router.agregar(/^\/admin\/?(?:preguntas)?$/, () => Admin.preguntas(), { rol: 'administrador' });
    Router.agregar(/^\/admin\/preguntas\/(nueva|[a-f0-9]+)$/, (id) => Admin.editar(id), { rol: 'administrador' });
    Router.agregar(/^\/admin\/formularios$/, () => Admin.formulariosVista(), { rol: 'administrador' });
    Router.agregar(/^\/admin\/formularios\/nuevo$/, () => Wizard.vista(), { rol: 'administrador' });
    Router.agregar(/^\/admin\/usuarios$/, () => Admin.usuariosVista(), { rol: 'administrador' });
    Router.agregar(/^\/admin\/respuestas$/, () => Admin.respuestasVista(), { rol: 'administrador' });
}

function initGlobal() {
    document.addEventListener('click', async (e) => {
        const accion = e.target.closest('[data-action]')?.dataset.action;
        if (accion === 'logout') {
            const ok = await Modal.abrir({
                titulo: '¿Cerrar sesión?',
                texto: Docente.quiz?.doc.respuestas.length ? 'Su avance en el cuestionario ya está guardado.' : '',
                icono: 'fa-solid fa-right-from-bracket',
                confirmar: 'Cerrar sesión'
            });
            if (!ok) return;
            Sesion.cerrar();
            Docente.quiz = null;
            toast('Sesión cerrada correctamente.', 'info');
            Router.ir('#/');
        } else if (accion === 'toggle-sidebar') {
            e.target.closest('.view').querySelector('.sidebar').classList.toggle('is-open');
        } else if (accion === 'close-sidebar') {
            cerrarSidebar();
        }
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') cerrarSidebar(); });
}

document.addEventListener('DOMContentLoaded', async () => {
    await sembrarDatos();
    migrarDatos();
    Modal.init();
    initGlobal();
    initLanding();
    Auth.init();
    Docente.init();
    Admin.init();
    Wizard.init();
    registrarRutas();
    window.addEventListener('hashchange', () => Router.resolver());
    await Router.resolver();
});

/* Utilidades de consola para la demo */
window.DVUS = {
    reiniciar() {
        Object.keys(localStorage).filter((k) => k.startsWith('dvus_')).forEach((k) => localStorage.removeItem(k));
        sessionStorage.removeItem('dvus_sesion');
        location.hash = '#/';
        location.reload();
    },
    Decision,
    Api
};

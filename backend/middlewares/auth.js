/* Protección de rutas con JWT (encabezado Authorization: Bearer <token>) y por rol. */
const Usuario = require('../models/Usuario');
const ApiError = require('../utils/ApiError');
const { verificarToken } = require('../services/auth.service');

/** Exige un token válido y carga el usuario (debe seguir existiendo y estar activo). */
async function autenticar(req, _res, next) {
    const [tipo, token] = String(req.headers.authorization || '').split(' ');
    if (tipo !== 'Bearer' || !token) throw ApiError.noAutenticado('Inicie sesión para continuar.', 'SESION');

    let datos;
    try {
        datos = verificarToken(token);
    } catch {
        throw ApiError.noAutenticado('Su sesión expiró. Inicie sesión de nuevo.', 'SESION');
    }

    const usuario = await Usuario.findById(datos.sub);
    if (!usuario) throw ApiError.noAutenticado('Su sesión ya no es válida. Inicie sesión de nuevo.', 'SESION');
    if (!usuario.activo) throw ApiError.noAutenticado('Su cuenta fue deshabilitada. Contacte al administrador de la DVUS.', 'SESION');

    req.usuario = usuario;
    next();
}

/** Permite solo los roles indicados (usar después de `autenticar`). */
const permitirRoles = (...roles) => (req, _res, next) => {
    if (!roles.includes(req.usuario?.rol)) throw ApiError.prohibido();
    next();
};

/* Rutas del administrador: para cualquier otro rol responden exactamente como una ruta que
   no existe (404 NO_EXISTE), para no revelar que hay un panel de administración. */
const soloAdmin = (req, _res, next) => {
    if (req.usuario?.rol !== 'administrador') throw ApiError.rutaInexistente(req);
    next();
};

module.exports = { autenticar, permitirRoles, soloAdmin, soloDocente: permitirRoles('docente') };

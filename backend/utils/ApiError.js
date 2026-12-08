/**
 * Error de negocio que la API devuelve como JSON:
 *   { codigo, mensaje, ...extra }  con el estado HTTP indicado.
 * El frontend lo convierte de nuevo en ApiError (mismo `codigo` que usaba la versión local).
 */
class ApiError extends Error {
    constructor(estado, codigo, mensaje, extra = {}) {
        super(mensaje);
        this.estado = estado;
        this.codigo = codigo;
        this.extra = extra;
    }

    static solicitud(mensaje, codigo = 'VALIDACION', extra) { return new ApiError(400, codigo, mensaje, extra); }
    static noAutenticado(mensaje = 'Inicie sesión para continuar.', codigo = 'NO_AUTENTICADO') { return new ApiError(401, codigo, mensaje); }
    static prohibido(mensaje = 'No tiene permiso para realizar esta acción.') { return new ApiError(403, 'PROHIBIDO', mensaje); }
    static noExiste(mensaje = 'El recurso no existe.') { return new ApiError(404, 'NO_EXISTE', mensaje); }
    /** Misma respuesta que una ruta que no existe (no revela qué rutas hay). */
    static rutaInexistente(req) { return ApiError.noExiste(`La ruta ${req.method} ${req.originalUrl} no existe.`); }
    static conflicto(mensaje, codigo = 'CONFLICTO', extra) { return new ApiError(409, codigo, mensaje, extra); }
}

module.exports = ApiError;

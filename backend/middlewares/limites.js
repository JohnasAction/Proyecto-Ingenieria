/* Límite de peticiones por IP para login y registro (complementa el bloqueo por cuenta). */
const { rateLimit } = require('express-rate-limit');

const respuesta = (mensaje) => ({ codigo: 'DEMASIADAS_PETICIONES', mensaje });

const limiteAuth = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 50,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: respuesta('Demasiadas solicitudes desde esta red. Espere unos minutos e intente de nuevo.')
});

const limiteRegistro = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 10,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: respuesta('Se crearon demasiadas cuentas desde esta red. Intente más tarde.')
});

module.exports = { limiteAuth, limiteRegistro };

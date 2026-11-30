/* Aplicación Express: middlewares globales, rutas /api y manejo de errores. */
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const env = require('./config/env');
const rutas = require('./routes');
const { rutaNoEncontrada, manejadorErrores } = require('./middlewares/errores');

const app = express();

app.disable('x-powered-by');
app.set('trust proxy', 1); // IP real detrás de un proxy (para el límite de peticiones)

app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));

// El frontend se abre aparte (Live Server): solo los orígenes de CORS_ORIGINS pueden llamar a la API
app.use(cors({
    origin(origen, listo) {
        // Sin origen = herramientas como Postman/curl o peticiones del mismo servidor
        if (!origen || env.CORS_ORIGENES.includes(origen)) return listo(null, true);
        listo(new Error(`CORS: el origen ${origen} no está permitido. Agréguelo a CORS_ORIGINS en .env.`));
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization']
}));

app.use(express.json({ limit: '100kb' }));

app.use('/api', rutas);
app.get('/', (_req, res) => res.json({ servicio: 'API Sistema DVUS', salud: '/api/salud' }));

app.use(rutaNoEncontrada);
app.use(manejadorErrores);

module.exports = app;

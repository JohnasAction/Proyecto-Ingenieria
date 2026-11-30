/* Variables de entorno (archivo backend/.env, ver .env.example).
   Se validan al arrancar para fallar con un mensaje claro y no a mitad de una petición. */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });

function requerida(nombre) {
    const valor = process.env[nombre];
    if (!valor || !valor.trim()) {
        console.error(`[DVUS] Falta la variable de entorno ${nombre}. Cópiela de .env.example a .env y complétela.`);
        process.exit(1);
    }
    return valor.trim();
}

const env = {
    PUERTO: Number(process.env.PORT) || 3000,
    MONGODB_URI: requerida('MONGODB_URI'),
    MONGODB_DB: (process.env.MONGODB_DB || 'dvus').trim(),
    JWT_SECRET: requerida('JWT_SECRET'),
    JWT_EXPIRA: (process.env.JWT_EXPIRES_IN || '8h').trim(),
    // Orígenes del frontend que pueden llamar a la API (Live Server usa 5500 por defecto)
    CORS_ORIGENES: (process.env.CORS_ORIGINS || 'http://127.0.0.1:5500,http://localhost:5500')
        .split(',').map((o) => o.trim()).filter(Boolean),
    BCRYPT_RONDAS: Number(process.env.BCRYPT_ROUNDS) || 10,
    PRODUCCION: process.env.NODE_ENV === 'production'
};

if (env.JWT_SECRET.length < 32) {
    console.warn('[DVUS] JWT_SECRET es corto: use al menos 32 caracteres aleatorios.');
}

module.exports = env;

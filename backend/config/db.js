const mongoose = require('mongoose');
const env = require('./env');

/** Conecta a MongoDB (Atlas o local, según MONGODB_URI). La base se crea sola con la primera escritura. */
async function conectarDB() {
    mongoose.set('strictQuery', true);
    try {
        await mongoose.connect(env.MONGODB_URI, { dbName: env.MONGODB_DB, serverSelectionTimeoutMS: 10000 });
        console.log(`[DVUS] MongoDB conectado (base "${env.MONGODB_DB}").`);
    } catch (err) {
        console.error('[DVUS] No se pudo conectar a MongoDB:', err.message);
        console.error('       Revise MONGODB_URI en .env y, si usa Atlas, que su IP esté en "Network Access".');
        process.exit(1);
    }
}

module.exports = conectarDB;

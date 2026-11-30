/* Punto de entrada del backend: conecta a MongoDB y levanta la API.
   Desarrollo: npm run dev  (nodemon reinicia al guardar cambios). */
const env = require('./config/env');
const conectarDB = require('./config/db');
const app = require('./app');

async function iniciar() {
    await conectarDB();
    app.listen(env.PUERTO, () => {
        console.log(`[DVUS] API escuchando en http://localhost:${env.PUERTO}/api`);
        console.log(`[DVUS] Orígenes permitidos (CORS): ${env.CORS_ORIGENES.join(', ')}`);
    });
}

iniciar();

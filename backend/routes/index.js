const { Router } = require('express');
const mongoose = require('mongoose');

const router = Router();

/** GET /api/salud — comprobar que la API y la base de datos responden. */
router.get('/salud', (_req, res) => {
    res.json({ ok: true, baseDeDatos: mongoose.connection.readyState === 1 ? 'conectada' : 'desconectada' });
});

router.use('/auth', require('./auth.routes'));
router.use('/usuarios', require('./usuarios.routes'));
router.use('/formularios', require('./formularios.routes'));
router.use('/preguntas', require('./preguntas.routes'));
router.use('/cuestionarios', require('./cuestionarios.routes'));
router.use('/admin', require('./admin.routes'));

module.exports = router;

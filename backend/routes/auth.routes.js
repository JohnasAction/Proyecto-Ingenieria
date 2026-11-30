const { Router } = require('express');
const ctrl = require('../controllers/auth.controller');
const { autenticar } = require('../middlewares/auth');
const { limiteAuth, limiteRegistro } = require('../middlewares/limites');

const router = Router();

router.post('/login', limiteAuth, ctrl.login);
router.post('/registro', limiteAuth, limiteRegistro, ctrl.registro);
router.get('/yo', autenticar, ctrl.yo);

module.exports = router;

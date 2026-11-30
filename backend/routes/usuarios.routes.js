const { Router } = require('express');
const ctrl = require('../controllers/usuarios.controller');
const { autenticar, soloAdmin } = require('../middlewares/auth');

const router = Router();

router.use(autenticar, soloAdmin);
router.get('/', ctrl.listar);
router.patch('/:id', ctrl.actualizar);

module.exports = router;

const { Router } = require('express');
const ctrl = require('../controllers/preguntas.controller');
const { autenticar, soloAdmin } = require('../middlewares/auth');

const router = Router();

router.use(autenticar);

// Docente y administrador (el docente solo recibe las activas)
router.get('/', ctrl.listar);

// Administrador
router.get('/siguiente-codigo', soloAdmin, ctrl.siguienteCodigo);
router.get('/:id', soloAdmin, ctrl.obtener);
router.post('/', soloAdmin, ctrl.crear);
router.put('/:id', soloAdmin, ctrl.actualizar);
router.delete('/:id', soloAdmin, ctrl.eliminar);

module.exports = router;

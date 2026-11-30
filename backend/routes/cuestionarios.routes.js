const { Router } = require('express');
const ctrl = require('../controllers/cuestionarios.controller');
const { autenticar, soloDocente } = require('../middlewares/auth');

const router = Router();

router.use(autenticar);

router.get('/', soloDocente, ctrl.misCuestionarios);
router.get('/:id', ctrl.obtener);
router.put('/:id', soloDocente, ctrl.guardar);
router.delete('/:id', soloDocente, ctrl.eliminar);

module.exports = router;

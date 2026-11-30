const { Router } = require('express');
const ctrl = require('../controllers/formularios.controller');
const { autenticar, soloAdmin } = require('../middlewares/auth');

const router = Router();

// Público: la landing muestra el catálogo
router.get('/', ctrl.listar);

// Administrador (las rutas fijas van antes de /:codigo)
router.get('/siguiente-codigo', autenticar, soloAdmin, ctrl.siguienteCodigo);
router.get('/borrador', autenticar, soloAdmin, ctrl.obtenerBorrador);
router.put('/borrador', autenticar, soloAdmin, ctrl.guardarBorrador);
router.delete('/borrador', autenticar, soloAdmin, ctrl.descartarBorrador);

router.post('/', autenticar, soloAdmin, ctrl.crear);
router.patch('/:codigo', autenticar, soloAdmin, ctrl.actualizar);
router.post('/:codigo/desactivar', autenticar, soloAdmin, ctrl.desactivar);
router.post('/:codigo/reactivar', autenticar, soloAdmin, ctrl.reactivar);
router.delete('/:codigo', autenticar, soloAdmin, ctrl.eliminar);

module.exports = router;

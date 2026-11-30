const { Router } = require('express');
const cuestionarios = require('../controllers/cuestionarios.controller');
const { autenticar, soloAdmin } = require('../middlewares/auth');

const router = Router();

router.use(autenticar, soloAdmin);
router.get('/cuestionarios', cuestionarios.todos);

module.exports = router;

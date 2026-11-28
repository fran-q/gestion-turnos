// ============================================================
// catalogoRouter.js
// Una sola ruta de solo lectura con las listas que usan los
// formularios del panel. Cuelga de /api/catalogos y reutiliza
// los middlewares que ya existían.
// ============================================================

const express = require('express');
const router = express.Router();
const catalogoController = require('../controllers/catalogoController');
const verificarToken = require('../middlewares/authMiddleware');
const autorizarRol = require('../middlewares/autorizarRol');


// Ids de la tabla rol
const ADMIN = 1;
const MEDICO = 2;


router.use(verificarToken);

// Son datos de referencia del centro, no datos de pacientes puntuales:
// los usan los formularios de administración
router.get('/', autorizarRol(ADMIN, MEDICO), catalogoController.obtenerCatalogos);


module.exports = router;

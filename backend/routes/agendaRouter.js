// ============================================================
// agendaRouter.js
// Rutas del bloqueo de agenda (SC-003). Todo lo de acá cuelga de
// /api/agenda y reutiliza los middlewares que ya existían.
// ============================================================

const express = require('express');
const router = express.Router();
const agendaController = require('../controllers/agendaController');
const verificarToken = require('../middlewares/authMiddleware');
const autorizarRol = require('../middlewares/autorizarRol');


// Ids de la tabla rol
const ADMIN = 1;
const MEDICO = 2;


// Sin token no se entra a ninguna ruta de agenda
router.use(verificarToken);


// Vista previa de los turnos que se cancelarían
router.get('/afectados', autorizarRol(ADMIN, MEDICO), agendaController.verTurnosAfectados);

// Consulta y alta de bloqueos
router.get('/bloqueos', autorizarRol(ADMIN, MEDICO), agendaController.listarBloqueos);
router.post('/bloqueos', autorizarRol(ADMIN), agendaController.bloquearAgenda);

// Levantar un bloqueo lo hace solo administración
router.delete('/bloqueos/:id', autorizarRol(ADMIN), agendaController.quitarBloqueo);


module.exports = router;

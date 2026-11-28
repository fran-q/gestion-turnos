// ============================================================
// agendaController.js
// Atiende los pedidos de bloqueo de agenda (SC-003): lee el pedido,
// elige el código de respuesta y arma el JSON. El SQL lo hace
// agendaService.
// ============================================================

const agendaService = require('../services/agendaService');
const { validarBloqueo } = require('../validators/bloqueoValidator');


// Traduce el motivo que devuelve el service a un código HTTP
const CODIGO_HTTP = {
    MEDICO_INEXISTENTE: 400,
    NO_ENCONTRADO: 404
};


// Vista previa: qué turnos se van a cancelar si se bloquea el período.
// Sirve para que el operador lo vea ANTES de confirmar el bloqueo.
async function verTurnosAfectados(req, res) {
    try {
        const { matricula, desde, hasta } = req.query;

        const errores = validarBloqueo({
            matricula_medico: matricula,
            fecha_desde: desde,
            fecha_hasta: hasta,
            motivo: 'consulta'          // en la vista previa el motivo no se pide
        });

        if (errores.length > 0) {
            return res.status(400).json({ errores });
        }

        const turnos = await agendaService.turnosAfectados(matricula, desde, hasta);

        res.json({
            matricula_medico: Number(matricula),
            fecha_desde: desde,
            fecha_hasta: hasta,
            cantidad: turnos.length,
            turnos
        });

    } catch (error) {
        console.error(error);
        res.status(500).json({
            error: 'Error al consultar los turnos del período'
        });
    }
}


// Bloquea el período y cancela los turnos que caen adentro.
// Las dos cosas pasan juntas: lo resuelve la transacción del service.
async function bloquearAgenda(req, res) {
    try {
        const datos = req.body || {};

        const errores = validarBloqueo(datos);

        if (errores.length > 0) {
            return res.status(400).json({ errores });
        }

        const resultado = await agendaService.bloquearAgenda(
            datos.matricula_medico,
            datos.fecha_desde,
            datos.fecha_hasta,
            datos.motivo
        );

        if (!resultado.ok) {
            return res.status(CODIGO_HTTP[resultado.motivo] || 400).json({
                error: resultado.error
            });
        }

        res.status(201).json({
            mensaje: 'Agenda bloqueada',
            id_bloqueo: resultado.id_bloqueo,
            turnos_cancelados: resultado.turnos_cancelados
        });

    } catch (error) {
        console.error(error);
        res.status(500).json({
            error: 'Error al bloquear la agenda'
        });
    }
}


// Lista los bloqueos cargados
async function listarBloqueos(req, res) {
    try {
        const bloqueos = await agendaService.listarBloqueos();

        res.json(bloqueos);

    } catch (error) {
        console.error(error);
        res.status(500).json({
            error: 'Error al obtener los bloqueos'
        });
    }
}


// Levanta un bloqueo. Los turnos ya cancelados no se reactivan.
async function quitarBloqueo(req, res) {
    try {
        const borrado = await agendaService.quitarBloqueo(req.params.id);

        if (!borrado) {
            return res.status(404).json({
                error: `No existe el bloqueo ${req.params.id}`
            });
        }

        res.json({
            mensaje: 'Bloqueo eliminado. Los turnos cancelados no se reactivan.'
        });

    } catch (error) {
        console.error(error);
        res.status(500).json({
            error: 'Error al eliminar el bloqueo'
        });
    }
}


module.exports = {
    verTurnosAfectados,
    bloquearAgenda,
    listarBloqueos,
    quitarBloqueo
};

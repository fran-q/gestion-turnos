// ============================================================
// agendaService.js
// Resuelve la SC-003: bloquear la agenda de un médico durante un
// período, cancelando los turnos que caigan adentro y evitando
// que se asignen nuevos mientras el bloqueo esté vigente.
// ============================================================

const db = require('../config/database');


// Turnos activos de un médico dentro de un período.
// Sirve para mostrarle al operador qué va a cancelar antes de hacerlo.
async function turnosAfectados(matricula_medico, fecha_desde, fecha_hasta) {
    const [turnos] = await db.execute(
        `SELECT t.id_turno, t.fecha_turno, t.hora_turno, t.estado_turno,
                p.nombre_paciente, p.apellido_paciente,
                pr.nombre_practica
         FROM turno t
         JOIN paciente p  ON t.dni_paciente = p.dni_paciente
         JOIN practica pr ON t.id_practica  = pr.id_practica
         WHERE t.matricula_medico = ?
           AND t.fecha_turno BETWEEN ? AND ?
           AND t.estado_turno <> 'Cancelado'
         ORDER BY t.fecha_turno, t.hora_turno`,
        [matricula_medico, fecha_desde, fecha_hasta]
    );

    return turnos;
}


// Devuelve el bloqueo vigente que cubre esa fecha, o null si no hay.
// La usa el validator para rechazar turnos nuevos.
async function bloqueoQueCubre(matricula_medico, fecha) {
    const [filas] = await db.execute(
        // Las fechas se formatean en la consulta para poder mostrarlas
        // directo en el mensaje de error
        `SELECT id_bloqueo,
                DATE_FORMAT(fecha_desde, '%d/%m/%Y') AS fecha_desde,
                DATE_FORMAT(fecha_hasta, '%d/%m/%Y') AS fecha_hasta,
                motivo
         FROM bloqueo_agenda
         WHERE matricula_medico = ?
           AND ? BETWEEN fecha_desde AND fecha_hasta
         LIMIT 1`,
        [matricula_medico, fecha]
    );

    return filas.length > 0 ? filas[0] : null;
}


// ============================================================
// BLOQUEAR LA AGENDA
//
// Son dos cambios que tienen que pasar juntos: registrar el
// bloqueo y cancelar los turnos de ese período. Si se guardara
// el bloqueo y fallara la cancelación, quedarían turnos activos
// en días en los que el médico no atiende.
//
// Por eso va todo en una transacción, sobre una misma conexión.
// ============================================================
async function bloquearAgenda(matricula_medico, fecha_desde, fecha_hasta, motivo) {
    const conexion = await db.getConnection();

    try {
        await conexion.beginTransaction();

        // Se bloquea al médico: dos bloqueos simultáneos del mismo
        // profesional se procesan uno después del otro.
        const [medicos] = await conexion.execute(
            'SELECT matricula_medico FROM medico WHERE matricula_medico = ? FOR UPDATE',
            [matricula_medico]
        );

        if (medicos.length === 0) {
            await conexion.rollback();
            return {
                ok: false,
                motivo: 'MEDICO_INEXISTENTE',
                error: `La matrícula ${matricula_medico} no corresponde a un médico registrado`
            };
        }

        // Se buscan y bloquean los turnos del período
        const [turnos] = await conexion.execute(
            `SELECT id_turno
             FROM turno
             WHERE matricula_medico = ?
               AND fecha_turno BETWEEN ? AND ?
               AND estado_turno <> 'Cancelado'
             FOR UPDATE`,
            [matricula_medico, fecha_desde, fecha_hasta]
        );

        // La política elegida: cancelar los turnos afectados
        let cancelados = 0;

        if (turnos.length > 0) {
            const [resultado] = await conexion.execute(
                // El motivo queda guardado en cada turno: asi el operador
                // sabe por que se cayo sin tener que buscar el bloqueo
                `UPDATE turno
                 SET estado_turno = 'Cancelado',
                     motivo_cancelacion = ?,
                     medico_confirmacion = NULL,
                     fecha_confirmacion = NULL
                 WHERE matricula_medico = ?
                   AND fecha_turno BETWEEN ? AND ?
                   AND estado_turno <> 'Cancelado'`,
                [`Agenda bloqueada: ${motivo}`, matricula_medico, fecha_desde, fecha_hasta]
            );

            cancelados = resultado.affectedRows;
        }

        const [alta] = await conexion.execute(
            `INSERT INTO bloqueo_agenda
                (matricula_medico, fecha_desde, fecha_hasta, motivo, turnos_cancelados)
             VALUES (?, ?, ?, ?, ?)`,
            [matricula_medico, fecha_desde, fecha_hasta, motivo, cancelados]
        );

        await conexion.commit();

        return {
            ok: true,
            id_bloqueo: alta.insertId,
            turnos_cancelados: cancelados
        };

    } catch (error) {
        // Si falla cualquiera de los dos pasos, no se guarda ninguno
        await conexion.rollback();
        throw error;

    } finally {
        conexion.release();
    }
}


// Lista los bloqueos cargados, del más nuevo al más viejo
async function listarBloqueos() {
    const [bloqueos] = await db.query(
        `SELECT b.id_bloqueo, b.matricula_medico, b.fecha_desde, b.fecha_hasta,
                b.motivo, b.turnos_cancelados, b.fecha_creacion,
                m.apellido_medico, m.nombre_medico
         FROM bloqueo_agenda b
         JOIN medico m ON b.matricula_medico = m.matricula_medico
         ORDER BY b.id_bloqueo DESC`
    );

    return bloqueos;
}


// Levanta un bloqueo. Los turnos cancelados no se reactivan:
// hay que volver a darlos de alta.
async function quitarBloqueo(id_bloqueo) {
    const [resultado] = await db.execute(
        'DELETE FROM bloqueo_agenda WHERE id_bloqueo = ?',
        [id_bloqueo]
    );

    return resultado.affectedRows === 1;
}


module.exports = {
    turnosAfectados,
    bloqueoQueCubre,
    bloquearAgenda,
    listarBloqueos,
    quitarBloqueo
};

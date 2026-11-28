// ============================================================
// turnoService.js
// Acá vive todo el SQL de los turnos y las reglas de negocio, como
// qué cambios de estado están permitidos. No conoce req ni res, así
// que se puede usar desde cualquier lado.
// ============================================================

const db = require('../config/database');
const { existePaciente, existeMedico, validarTurno } = require('../validators/turnoValidator');


// Servicio del médico: define qué turnos puede ver un usuario con rol MEDICO
async function servicioDelMedico(matricula_medico) {
    const [filas] = await db.execute(
        'SELECT id_servicio FROM medico WHERE matricula_medico = ?',
        [matricula_medico]
    );

    return filas.length > 0 ? filas[0].id_servicio : null;
}


// Servicio al que pertenece un turno, para comprobar si un médico puede tocarlo
async function servicioDeTurno(id_turno) {
    const [filas] = await db.execute(
        `SELECT pr.id_servicio
         FROM turno t
         JOIN practica pr ON t.id_practica = pr.id_practica
         WHERE t.id_turno = ?`,
        [id_turno]
    );

    return filas.length > 0 ? filas[0].id_servicio : null;
}


// Lista los turnos con los nombres ya resueltos y los próximos primero.
// Los mismos filtros sirven para la búsqueda del panel y para el recorte por rol.
async function obtenerTodos(filtros = {}) {
    const condiciones = [];
    const valores = [];

    if (filtros.fecha) {
        condiciones.push('t.fecha_turno = ?');
        valores.push(filtros.fecha);
    }

    if (filtros.estado) {
        condiciones.push('t.estado_turno = ?');
        valores.push(filtros.estado);
    }

    if (filtros.dni_paciente) {
        condiciones.push('t.dni_paciente = ?');
        valores.push(filtros.dni_paciente);
    }

    if (filtros.id_servicio) {
        condiciones.push('pr.id_servicio = ?');
        valores.push(filtros.id_servicio);
    }

    // Búsqueda libre por nombre o apellido
    if (filtros.texto) {
        condiciones.push('(p.nombre_paciente LIKE ? OR p.apellido_paciente LIKE ?)');
        valores.push(`%${filtros.texto}%`, `%${filtros.texto}%`);
    }

    const where = condiciones.length > 0
        ? 'WHERE ' + condiciones.join(' AND ')
        : '';

    const [turnos] = await db.execute(`
        SELECT
            t.id_turno,
            t.fecha_turno,
            t.hora_turno,
            t.medio_solicitado,
            t.estado_turno,
            t.motivo_cancelacion,
            t.fecha_confirmacion,
            t.medico_confirmacion,
            t.dni_paciente,
            t.matricula_medico,
            p.nombre_paciente,
            p.apellido_paciente,
            pr.nombre_practica,
            pr.duracion,
            m.apellido_medico,
            m.nombre_medico,
            s.nombre_servicio,
            e.nombre_equipo,
            TIMESTAMP(t.fecha_turno, t.hora_turno) < NOW() AS ya_paso
        FROM turno t
        JOIN paciente p  ON t.dni_paciente = p.dni_paciente
        JOIN practica pr ON t.id_practica  = pr.id_practica
        JOIN servicio s  ON pr.id_servicio = s.id_servicio
        LEFT JOIN equipo e ON t.id_equipo  = e.id_equipo
        LEFT JOIN medico m ON t.matricula_medico = m.matricula_medico
        ${where}
        ORDER BY ya_paso ASC, t.fecha_turno ASC, t.hora_turno ASC
    `, valores);

    return turnos;
}


// Devuelve un turno por su id, o null si no existe
async function obtenerPorId(id_turno) {
    const [turnos] = await db.execute(
        'SELECT * FROM turno WHERE id_turno = ?',
        [id_turno]
    );

    return turnos.length > 0 ? turnos[0] : null;
}


// Igual que la anterior pero agrega si el turno ya pasó, según el reloj de MySQL
async function obtenerConMarcaTemporal(id_turno) {
    const [turnos] = await db.execute(
        `SELECT *, TIMESTAMP(fecha_turno, hora_turno) < NOW() AS ya_paso
         FROM turno
         WHERE id_turno = ?`,
        [id_turno]
    );

    return turnos.length > 0 ? turnos[0] : null;
}


// Inserta el turno; da por hecho que los datos ya fueron validados
async function crearTurno(datos) {
    const {
        fecha_turno,
        hora_turno,
        medio_solicitado = null,
        estado_turno,
        fecha_confirmacion = null,
        medico_confirmacion = null,
        dni_paciente,
        id_practica,
        matricula_medico,
        id_equipo = null,
        id_disponibilidad = null
    } = datos;

    const [resultado] = await db.execute(
        `INSERT INTO turno
        (
            fecha_turno,
            hora_turno,
            medio_solicitado,
            estado_turno,
            fecha_confirmacion,
            medico_confirmacion,
            dni_paciente,
            id_practica,
            matricula_medico,
            id_equipo,
            id_disponibilidad
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
            fecha_turno,
            hora_turno,
            medio_solicitado,
            estado_turno,
            fecha_confirmacion,
            medico_confirmacion,
            dni_paciente,
            id_practica,
            matricula_medico,
            id_equipo,
            id_disponibilidad
        ]
    );

    return await obtenerPorId(resultado.insertId);
}


// ============================================================
// SC-004 — ASIGNACION MASIVA DE TURNOS
//
// Llega una lista de turnos y se cargan todos en una sola
// operacion. Politica elegida: TODO O NADA. Si una sola fila
// tiene un problema, no se guarda ninguna. Asi la carga masiva
// nunca deja la agenda a medio cargar.
//
// El trabajo se hace en dos pasadas:
//   1) se validan todas las filas con el mismo validator que usa
//      el POST de a uno, y se junta la lista de errores por fila;
//   2) si no hubo errores, se insertan dentro de una transaccion.
//
// La segunda pasada vuelve a chequear el choque de horarios, pero
// esta vez adentro de la transaccion y sobre la misma conexion.
// Eso resuelve dos cosas que la pasada 1 no puede ver:
//   - dos filas de la misma lista que choquen entre si (la consulta
//     ve los INSERT que la propia transaccion ya hizo);
//   - un turno que otro operador cargo mientras se validaba.
// ============================================================
async function crearVariosTurnos(lista) {
    if (!Array.isArray(lista) || lista.length === 0) {
        return {
            ok: false,
            motivo: 'LISTA_VACIA',
            error: 'Hay que enviar una lista con al menos un turno'
        };
    }

    // ---- Pasada 1: validar todas las filas ----
    const rechazadas = [];

    for (let i = 0; i < lista.length; i++) {
        const errores = await validarTurno(lista[i]);

        if (errores.length > 0) {
            rechazadas.push({ fila: i + 1, errores });
        }
    }

    if (rechazadas.length > 0) {
        return {
            ok: false,
            motivo: 'DATOS_INVALIDOS',
            recibidas: lista.length,
            procesadas: 0,
            rechazadas
        };
    }

    // ---- Pasada 2: insertar todo junto ----
    const conexion = await db.getConnection();

    try {
        await conexion.beginTransaction();

        const ids = [];

        for (let i = 0; i < lista.length; i++) {
            const fila = i + 1;
            const turno = lista[i];

            // Se bloquea al medico: otra carga masiva del mismo
            // profesional espera a que esta termine
            await conexion.execute(
                'SELECT matricula_medico FROM medico WHERE matricula_medico = ? FOR UPDATE',
                [turno.matricula_medico]
            );

            // Choque de horario del medico, contando la duracion de
            // cada practica. Incluye lo que esta misma lista ya inserto.
            //
            // Aca se cuentan los Reservados y los Confirmados, no solo
            // los Confirmados como en la regla 10 del validator: en una
            // carga masiva la administracion esta ASIGNANDO turnos, no
            // recibiendo pedidos, asi que dos filas para el mismo medico
            // y horario son un error de carga.
            const [choques] = await conexion.execute(
                `SELECT t.id_turno
                 FROM turno t
                 JOIN practica p ON t.id_practica = p.id_practica
                 WHERE t.matricula_medico = ?
                   AND t.fecha_turno = ?
                   AND t.estado_turno <> 'Cancelado'
                   AND TIME_TO_SEC(?) < TIME_TO_SEC(t.hora_turno) + p.duracion * 60
                   AND TIME_TO_SEC(t.hora_turno) < TIME_TO_SEC(?) + (
                        SELECT duracion FROM practica WHERE id_practica = ?
                   ) * 60
                 FOR UPDATE`,
                [
                    turno.matricula_medico,
                    turno.fecha_turno,
                    turno.hora_turno,
                    turno.hora_turno,
                    turno.id_practica
                ]
            );

            if (choques.length > 0) {
                // Un solo conflicto tira abajo toda la carga
                await conexion.rollback();

                return {
                    ok: false,
                    motivo: 'CONFLICTO_HORARIO',
                    recibidas: lista.length,
                    procesadas: 0,
                    rechazadas: [{
                        fila,
                        // Si el id choca con uno que inserto esta misma carga,
                        // el problema esta entre dos filas de la lista
                        errores: [ ids.includes(choques[0].id_turno)
                            ? `Esta fila choca con otra fila de la misma carga: el medico ${turno.matricula_medico} no puede atender dos turnos a la vez`
                            : `El medico ${turno.matricula_medico} ya tiene el turno ${choques[0].id_turno} en ese horario`
                        ]
                    }]
                };
            }

            const [alta] = await conexion.execute(
                `INSERT INTO turno
                    (fecha_turno, hora_turno, medio_solicitado, estado_turno,
                     dni_paciente, id_practica, matricula_medico, id_equipo)
                 VALUES (?, ?, ?, 'Reservado', ?, ?, ?, ?)`,
                [
                    turno.fecha_turno,
                    turno.hora_turno,
                    turno.medio_solicitado,
                    turno.dni_paciente,
                    turno.id_practica,
                    turno.matricula_medico,
                    turno.id_equipo ?? null
                ]
            );

            ids.push(alta.insertId);
        }

        await conexion.commit();

        // Ya confirmada la transaccion, se leen los turnos creados
        const creados = [];

        for (const id of ids) {
            creados.push(await obtenerPorId(id));
        }

        return {
            ok: true,
            recibidas: lista.length,
            procesadas: creados.length,
            rechazadas: [],
            turnos: creados
        };

    } catch (error) {
        // Cualquier falla deja la base como estaba
        await conexion.rollback();
        throw error;

    } finally {
        conexion.release();
    }
}


// Turnos de un paciente, sin los cancelados.
// Devuelve null si el paciente no existe, y [] si existe pero no tiene turnos.
async function obtenerTurnosPorPaciente(dni_paciente) {
    if (!(await existePaciente(dni_paciente))) {
        return null;
    }

    const [turnos] = await db.execute(
        `SELECT
            t.id_turno,
            t.fecha_turno,
            t.hora_turno,
            t.medio_solicitado,
            t.estado_turno,
            t.fecha_confirmacion,
            t.medico_confirmacion,
            p.nombre_practica,
            p.duracion,
            s.nombre_servicio,
            e.nombre_equipo
         FROM turno t
         JOIN practica p ON t.id_practica = p.id_practica
         JOIN servicio s ON p.id_servicio = s.id_servicio
         LEFT JOIN equipo e ON t.id_equipo = e.id_equipo
         WHERE t.dni_paciente = ?
           AND t.estado_turno <> 'Cancelado'
         ORDER BY t.fecha_turno, t.hora_turno`,
        [dni_paciente]
    );

    return turnos;
}


// ============================================================
// SC-001 — CONFIRMAR TURNO (con control de concurrencia)
//
// Dos operadores pueden apretar "Confirmar" al mismo tiempo para
// turnos del mismo médico y horario. Si solo se chequeara antes de
// actualizar, los dos pasarían el chequeo y quedarían superpuestos.
//
// Para evitarlo todo ocurre dentro de una transacción y se bloquea
// la fila del médico con FOR UPDATE: la segunda confirmación queda
// esperando y, cuando entra, ya ve la primera confirmada.
//
// Los bloqueos se piden SIEMPRE en el mismo orden: primero el
// médico, después los turnos. Si cada operación los pidiera en
// orden distinto, dos transacciones podrían quedar esperándose
// entre sí (abrazo mortal) y MySQL abortaría una.
// ============================================================
async function confirmarTurno(id_turno, matricula_medico) {
    const conexion = await db.getConnection();

    try {
        await conexion.beginTransaction();

        // Lectura sin bloqueo, solo para saber de qué médico es el turno
        const [cabecera] = await conexion.execute(
            'SELECT matricula_medico FROM turno WHERE id_turno = ?',
            [id_turno]
        );

        if (cabecera.length === 0) {
            await conexion.rollback();
            return { ok: false, motivo: 'NO_ENCONTRADO', error: `No existe el turno ${id_turno}` };
        }

        // ---- Punto clave de la concurrencia ----
        // Se bloquea al médico que ATIENDE el turno, que es el recurso
        // compartido. Mientras esta transacción no termine, cualquier
        // otra confirmación del mismo médico espera en esta línea.
        if (cabecera[0].matricula_medico) {
            await conexion.execute(
                'SELECT matricula_medico FROM medico WHERE matricula_medico = ? FOR UPDATE',
                [cabecera[0].matricula_medico]
            );
        }

        // Con el médico ya bloqueado se toma el turno. El FOR UPDATE
        // además garantiza que los datos que se leen son los actuales.
        const [turnos] = await conexion.execute(
            `SELECT id_turno, estado_turno, fecha_turno, hora_turno, matricula_medico,
                    TIMESTAMP(fecha_turno, hora_turno) < NOW() AS ya_paso
             FROM turno
             WHERE id_turno = ?
             FOR UPDATE`,
            [id_turno]
        );

        if (turnos.length === 0) {
            await conexion.rollback();
            return { ok: false, motivo: 'NO_ENCONTRADO', error: `No existe el turno ${id_turno}` };
        }

        const turno = turnos[0];

        if (turno.estado_turno === 'Confirmado') {
            await conexion.rollback();
            return { ok: false, motivo: 'ESTADO_INVALIDO', error: 'El turno ya estaba confirmado' };
        }

        if (turno.estado_turno === 'Cancelado') {
            await conexion.rollback();
            return { ok: false, motivo: 'ESTADO_INVALIDO', error: 'Un turno Cancelado no se puede confirmar' };
        }

        if (Number(turno.ya_paso) === 1) {
            await conexion.rollback();
            return { ok: false, motivo: 'TURNO_PASADO', error: 'No se puede confirmar un turno que ya pasó' };
        }

        if (matricula_medico === undefined || matricula_medico === null) {
            await conexion.rollback();
            return { ok: false, motivo: 'FALTA_MEDICO', error: 'Hace falta medico_confirmacion para confirmar el turno' };
        }

        const [medicos] = await conexion.execute(
            'SELECT matricula_medico FROM medico WHERE matricula_medico = ?',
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

        // Recién ahora se busca el choque: si otra operación confirmó
        // primero, acá ya aparece.
        //
        // El FOR UPDATE del final no es decorativo: MySQL trabaja por
        // defecto en REPEATABLE READ, así que un SELECT común devuelve
        // la foto de la base del momento en que arrancó la transacción
        // y no vería la confirmación que la otra operación acaba de
        // hacer. FOR UPDATE obliga a leer el dato actual.
        const [choques] = await conexion.execute(
            `SELECT id_turno
             FROM turno
             WHERE matricula_medico = ?
               AND fecha_turno = ?
               AND hora_turno = ?
               AND estado_turno = 'Confirmado'
               AND id_turno <> ?
             FOR UPDATE`,
            [turno.matricula_medico, turno.fecha_turno, turno.hora_turno, id_turno]
        );

        if (choques.length > 0) {
            await conexion.rollback();
            return {
                ok: false,
                motivo: 'MEDICO_OCUPADO',
                error: `El médico ${turno.matricula_medico} ya tiene el turno ${choques[0].id_turno} confirmado en ese horario`
            };
        }

        await conexion.execute(
            `UPDATE turno
             SET estado_turno = 'Confirmado',
                 medico_confirmacion = ?,
                 fecha_confirmacion = NOW()
             WHERE id_turno = ?`,
            [matricula_medico, id_turno]
        );

        await conexion.commit();

        return { ok: true, turno: await obtenerPorId(id_turno) };

    } catch (error) {
        // Si algo falla, no queda nada a medias
        await conexion.rollback();
        throw error;

    } finally {
        conexion.release();
    }
}


// ============================================================
// SC-002 — CANCELAR TURNO (con control de concurrencia)
//
// Dos operadores pueden cancelar el mismo turno a la vez. Se
// bloquea la fila con FOR UPDATE: el segundo espera y, al entrar,
// encuentra el turno ya cancelado y recibe el rechazo.
//
// El horario se libera solo: todas las consultas de disponibilidad
// excluyen los turnos en estado Cancelado.
// ============================================================
async function cancelarTurno(id_turno) {
    const conexion = await db.getConnection();

    try {
        await conexion.beginTransaction();

        const [turnos] = await conexion.execute(
            `SELECT id_turno, estado_turno,
                    TIMESTAMP(fecha_turno, hora_turno) < NOW() AS ya_paso
             FROM turno
             WHERE id_turno = ?
             FOR UPDATE`,
            [id_turno]
        );

        if (turnos.length === 0) {
            await conexion.rollback();
            return { ok: false, motivo: 'NO_ENCONTRADO', error: `No existe el turno ${id_turno}` };
        }

        const turno = turnos[0];

        // El segundo operador llega hasta acá y se encuentra con esto
        if (turno.estado_turno === 'Cancelado') {
            await conexion.rollback();
            return { ok: false, motivo: 'ESTADO_INVALIDO', error: 'El turno ya se encontraba cancelado' };
        }

        if (Number(turno.ya_paso) === 1) {
            await conexion.rollback();
            return { ok: false, motivo: 'TURNO_PASADO', error: 'No se puede cancelar un turno que ya pasó' };
        }

        // Se limpian los campos de confirmación: un Cancelado no puede tenerlos
        await conexion.execute(
            `UPDATE turno
             SET estado_turno = 'Cancelado',
                 motivo_cancelacion = 'Cancelado desde el panel',
                 medico_confirmacion = NULL,
                 fecha_confirmacion = NULL
             WHERE id_turno = ?`,
            [id_turno]
        );

        await conexion.commit();

        return { ok: true, turno: await obtenerPorId(id_turno) };

    } catch (error) {
        await conexion.rollback();
        throw error;

    } finally {
        conexion.release();
    }
}


// Reprograma el turno. Si estaba Confirmado vuelve a Reservado,
// porque el paciente tiene que confirmar la fecha nueva.
async function actualizarTurno(id_turno, datos) {
    const turno = await obtenerConMarcaTemporal(id_turno);

    if (turno === null) {
        return { ok: false, motivo: 'NO_ENCONTRADO', error: `No existe el turno ${id_turno}` };
    }

    if (turno.estado_turno === 'Cancelado') {
        return { ok: false, motivo: 'ESTADO_INVALIDO', error: 'Un turno Cancelado no se puede modificar' };
    }

    if (Number(turno.ya_paso) === 1) {
        return { ok: false, motivo: 'TURNO_PASADO', error: 'No se puede modificar un turno que ya pasó' };
    }

    const {
        fecha_turno,
        hora_turno,
        medio_solicitado = null,
        dni_paciente,
        id_practica,
        matricula_medico,
        id_equipo = null,
        id_disponibilidad = null
    } = datos;

    await db.execute(
        `UPDATE turno
         SET fecha_turno = ?,
             hora_turno = ?,
             medio_solicitado = ?,
             estado_turno = 'Reservado',
             motivo_cancelacion = NULL,
             fecha_confirmacion = NULL,
             medico_confirmacion = NULL,
             dni_paciente = ?,
             id_practica = ?,
             matricula_medico = ?,
             id_equipo = ?,
             id_disponibilidad = ?
         WHERE id_turno = ?`,
        [
            fecha_turno,
            hora_turno,
            medio_solicitado,
            dni_paciente,
            id_practica,
            matricula_medico,
            id_equipo,
            id_disponibilidad,
            id_turno
        ]
    );

    return {
        ok: true,
        turno: await obtenerPorId(id_turno),
        volvioAReservado: turno.estado_turno === 'Confirmado'
    };
}


// Borra el turno de la base; cancelar en cambio lo conserva como historial
async function eliminarTurno(id_turno) {
    const turno = await obtenerPorId(id_turno);

    if (turno === null) {
        return { ok: false, motivo: 'NO_ENCONTRADO', error: `No existe el turno ${id_turno}` };
    }

    try {
        await db.execute(
            'DELETE FROM turno WHERE id_turno = ?',
            [id_turno]
        );

    } catch (error) {
        // Puede estar referenciado desde la tabla registra
        if (error.code === 'ER_ROW_IS_REFERENCED_2' || error.code === 'ER_ROW_IS_REFERENCED') {
            return {
                ok: false,
                motivo: 'ESTADO_INVALIDO',
                error: 'El turno no se puede eliminar porque tiene un médico asignado en la tabla registra'
            };
        }

        throw error;
    }

    return { ok: true, turno };
}


module.exports = {
    obtenerTodos,
    obtenerPorId,
    crearTurno,
    crearVariosTurnos,
    obtenerTurnosPorPaciente,
    confirmarTurno,
    cancelarTurno,
    actualizarTurno,
    eliminarTurno,
    servicioDelMedico,
    servicioDeTurno
};

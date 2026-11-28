// ============================================================
// pruebas-final.js
// Batería de pruebas de las cuatro solicitudes de cambio del final.
//
// Cómo correrla:
//   1) levantar el servidor en otra consola:  node backend/server.js
//   2) node pruebas/pruebas-final.js
//
// Las credenciales se leen del backend/.env (que no se sube al
// repositorio). Hacen falta estas cuatro variables:
//   TEST_ADMIN_EMAIL, TEST_ADMIN_PASS
//   TEST_PACIENTE_EMAIL, TEST_PACIENTE_PASS
//
// Solo usa fechas futuras: los turnos históricos no se tocan.
// Al terminar deja el registro en entregables/evidencias-pruebas.txt
// ============================================================

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', 'backend', '.env') });
const db = require('../backend/config/database');

const API = 'http://localhost:3000';

const CUENTA_ADMIN = {
    email: process.env.TEST_ADMIN_EMAIL,
    password: process.env.TEST_ADMIN_PASS
};

const CUENTA_PACIENTE = {
    email: process.env.TEST_PACIENTE_EMAIL,
    password: process.env.TEST_PACIENTE_PASS
};

let tokenAdmin = null;
let tokenPaciente = null;
let ok = 0, fallo = 0;
const detalle = [];


function chequear(nombre, condicion, extra = '') {
    if (condicion) {
        ok++;
        console.log(`  OK    ${nombre}`);
    } else {
        fallo++;
        console.log(`  FALLA ${nombre}   ${extra}`);
    }
    detalle.push({ nombre, ok: !!condicion, extra });
}


// Pedido HTTP con el token puesto en la cabecera
async function pedir(metodo, ruta, cuerpo = null, token = tokenAdmin) {
    const respuesta = await fetch(API + ruta, {
        method: metodo,
        headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: 'Bearer ' + token } : {})
        },
        body: cuerpo ? JSON.stringify(cuerpo) : undefined
    });

    let body = null;
    try { body = await respuesta.json(); } catch (error) { body = null; }

    return { status: respuesta.status, body };
}


const sql = async (consulta, valores = []) => {
    const [filas] = await db.query(consulta, valores);
    return filas;
};


// Fecha futura en formato AAAA-MM-DD, salteando los domingos
function fechaFutura(dias) {
    const d = new Date();
    d.setDate(d.getDate() + dias);
    if (d.getDay() === 0) d.setDate(d.getDate() + 1);

    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}


const F1 = fechaFutura(5);     // día de prueba 1
const F2 = fechaFutura(6);     // día de prueba 2
const FB1 = fechaFutura(20);   // inicio del período que se bloquea
const FB2 = fechaFutura(22);   // fin del período que se bloquea

const MEDICO = 1001;           // hace las prácticas 1 y 2
const OTRO_MEDICO = 1003;      // hace 3, 4 y 18, pero no la 1
const PRACTICA = 1;            // Consulta clínica, 30 minutos
const P1 = 30100101, P2 = 30100202, P3 = 30100303, P4 = 30100404, P5 = 30100505;


// Arma el cuerpo de un turno de prueba
const turno = (dni, hora, fecha = F1, extra = {}) => ({
    fecha_turno: fecha,
    hora_turno: hora,
    medio_solicitado: 'Web',
    estado_turno: 'Reservado',
    dni_paciente: dni,
    id_practica: PRACTICA,
    matricula_medico: MEDICO,
    ...extra
});


(async () => {
    if (!CUENTA_ADMIN.email || !CUENTA_ADMIN.password) {
        console.log('\nFaltan las variables TEST_ADMIN_EMAIL y TEST_ADMIN_PASS en backend/.env\n');
        process.exit(1);
    }

    console.log('\n=== LIMPIEZA PREVIA ===');

    // Solo se borran los turnos de prueba de este médico en fechas
    // futuras. Los turnos originales son todos pasados y no se tocan.
    const viejos = await sql(
        'SELECT id_turno FROM turno WHERE fecha_turno >= ? AND matricula_medico = ?',
        [F1, MEDICO]
    );

    for (const v of viejos) {
        await sql('DELETE FROM turno WHERE id_turno = ?', [v.id_turno]);
    }

    const bloqueosViejos = await sql(
        'SELECT id_bloqueo FROM bloqueo_agenda WHERE matricula_medico = ?',
        [MEDICO]
    );

    for (const b of bloqueosViejos) {
        await sql('DELETE FROM bloqueo_agenda WHERE id_bloqueo = ?', [b.id_bloqueo]);
    }

    console.log(`  turnos de prueba anteriores borrados: ${viejos.length}`);
    console.log(`  fechas de prueba: ${F1} y ${F2} | bloqueo: ${FB1} a ${FB2}`);


    console.log('\n=== LOGIN ===');

    let r = await pedir('POST', '/api/auth/login', CUENTA_ADMIN, null);
    tokenAdmin = r.body && r.body.token;
    chequear('login del administrador devuelve token', !!tokenAdmin, JSON.stringify(r.body).slice(0, 200));

    if (!tokenAdmin) process.exit(1);

    r = await pedir('POST', '/api/auth/login', CUENTA_PACIENTE, null);
    tokenPaciente = r.body && r.body.token;
    chequear('login del paciente devuelve token', !!tokenPaciente);


    // ------------------------------------------------------------
    console.log('\n=== SC-004: ASIGNACION MASIVA ===');

    r = await pedir('POST', '/api/turnos/lote', {
        turnos: [turno(P1, '09:00'), turno(P2, '09:30'), turno(P3, '10:00')]
    });
    chequear('carga masiva valida devuelve 201', r.status === 201, 'status ' + r.status + ' ' + JSON.stringify(r.body).slice(0, 300));
    chequear('procesa las 3 filas', r.body && r.body.procesadas === 3, JSON.stringify(r.body && r.body.procesadas));

    let antes = (await sql('SELECT COUNT(*) c FROM turno'))[0].c;
    r = await pedir('POST', '/api/turnos/lote', {
        turnos: [turno(P1, '11:00'), turno(99999999, '11:30'), turno(P2, '12:00')]
    });
    let despues = (await sql('SELECT COUNT(*) c FROM turno'))[0].c;
    chequear('una fila invalida rechaza toda la carga (400)', r.status === 400, 'status ' + r.status);
    chequear('informa cual es la fila con error', r.body && r.body.rechazadas && r.body.rechazadas[0].fila === 2, JSON.stringify(r.body && r.body.rechazadas));
    chequear('no inserto nada: politica todo o nada', antes === despues, `${antes} -> ${despues}`);

    antes = (await sql('SELECT COUNT(*) c FROM turno'))[0].c;
    r = await pedir('POST', '/api/turnos/lote', {
        turnos: [turno(P1, '15:00'), turno(P2, '15:00')]
    });
    despues = (await sql('SELECT COUNT(*) c FROM turno'))[0].c;
    chequear('dos filas de la misma lista que chocan dan 409', r.status === 409, 'status ' + r.status + ' ' + JSON.stringify(r.body).slice(0, 200));
    chequear('el choque interno no deja nada insertado', antes === despues, `${antes} -> ${despues}`);

    r = await pedir('POST', '/api/turnos/lote', { turnos: [] });
    chequear('lista vacia da 400', r.status === 400);

    if (tokenPaciente) {
        r = await pedir('POST', '/api/turnos/lote', { turnos: [turno(P1, '16:00')] }, tokenPaciente);
        chequear('un paciente no puede hacer carga masiva (403)', r.status === 403, 'status ' + r.status);
    }


    // ------------------------------------------------------------
    console.log('\n=== VALIDACIONES NUEVAS DEL MEDICO ===');

    r = await pedir('POST', '/api/turnos', turno(P4, '17:00', F1, { matricula_medico: OTRO_MEDICO }));
    chequear('rechaza un medico que no hace esa practica', r.status === 400 && JSON.stringify(r.body).includes('no realiza'), JSON.stringify(r.body).slice(0, 200));

    r = await pedir('POST', '/api/turnos', turno(P4, '17:00', F1, { matricula_medico: 99999 }));
    chequear('rechaza una matricula inexistente', r.status === 400, JSON.stringify(r.body).slice(0, 150));

    const sinMedico = turno(P4, '17:30');
    delete sinMedico.matricula_medico;
    r = await pedir('POST', '/api/turnos', sinMedico);
    chequear('matricula_medico es obligatoria', r.status === 400 && JSON.stringify(r.body).includes('matricula_medico es obligatorio'));


    // ------------------------------------------------------------
    console.log('\n=== SC-001: CONFIRMACION DE TURNOS ===');

    // Dos pedidos distintos para el mismo medico y horario: son
    // Reservados, asi que los dos pueden existir
    r = await pedir('POST', '/api/turnos', turno(P1, '08:00', F2));
    const tA = r.body && r.body.id_turno;
    r = await pedir('POST', '/api/turnos', turno(P2, '08:00', F2));
    const tB = r.body && r.body.id_turno;
    chequear('se pueden reservar dos pedidos para el mismo horario', !!tA && !!tB, `${tA} / ${tB}`);

    r = await pedir('PATCH', `/api/turnos/${tA}/confirmar`, { medico_confirmacion: MEDICO });
    chequear('confirma un turno disponible (200)', r.status === 200, 'status ' + r.status + ' ' + JSON.stringify(r.body).slice(0, 200));

    r = await pedir('PATCH', `/api/turnos/${tB}/confirmar`, { medico_confirmacion: MEDICO });
    chequear('rechaza la confirmacion incompatible (409)', r.status === 409, 'status ' + r.status + ' ' + JSON.stringify(r.body).slice(0, 200));
    chequear('la respuesta explica el motivo', r.body && /ya tiene el turno/.test(r.body.error || ''), JSON.stringify(r.body));

    r = await pedir('POST', '/api/turnos', turno(P3, '08:00', F2));
    chequear('no deja reservar sobre un horario ya confirmado', r.status === 400 && JSON.stringify(r.body).includes('confirmado'), JSON.stringify(r.body).slice(0, 200));

    // ---- Prueba de concurrencia: dos confirmaciones a la vez ----
    r = await pedir('POST', '/api/turnos', turno(P1, '11:00', F2));
    const cA = r.body && r.body.id_turno;
    r = await pedir('POST', '/api/turnos', turno(P2, '11:00', F2));
    const cB = r.body && r.body.id_turno;

    const simultaneas = await Promise.all([
        pedir('PATCH', `/api/turnos/${cA}/confirmar`, { medico_confirmacion: MEDICO }),
        pedir('PATCH', `/api/turnos/${cB}/confirmar`, { medico_confirmacion: MEDICO })
    ]);
    const exitos = simultaneas.filter(x => x.status === 200).length;
    const rechazos = simultaneas.filter(x => x.status === 409).length;
    chequear('dos confirmaciones simultaneas: pasa una sola', exitos === 1 && rechazos === 1,
        simultaneas.map(x => x.status + ':' + JSON.stringify(x.body).slice(0, 90)).join(' || '));

    const confirmados = await sql(
        "SELECT COUNT(*) c FROM turno WHERE matricula_medico = ? AND fecha_turno = ? AND hora_turno = '11:00:00' AND estado_turno = 'Confirmado'",
        [MEDICO, F2]
    );
    chequear('en la base queda un solo confirmado en ese horario', Number(confirmados[0].c) === 1, 'confirmados: ' + confirmados[0].c);

    // ---- Misma prueba pero con 5 pedidos a la vez ----
    const cincoIds = [];

    for (const dni of [P1, P2, P3, P4, P5]) {
        r = await pedir('POST', '/api/turnos', turno(dni, '13:00', F2));
        if (r.body && r.body.id_turno) cincoIds.push(r.body.id_turno);
    }
    chequear('se reservan 5 pedidos para el mismo horario', cincoIds.length === 5, 'creados: ' + cincoIds.length);

    const cinco = await Promise.all(
        cincoIds.map(id => pedir('PATCH', `/api/turnos/${id}/confirmar`, { medico_confirmacion: MEDICO }))
    );
    const cincoOk = cinco.filter(x => x.status === 200).length;
    const cincoNo = cinco.filter(x => x.status === 409).length;
    chequear('5 confirmaciones simultaneas: pasa una sola', cincoOk === 1 && cincoNo === 4,
        cinco.map(x => x.status).join(' / '));

    const unico = await sql(
        "SELECT COUNT(*) c FROM turno WHERE matricula_medico = ? AND fecha_turno = ? AND hora_turno = '13:00:00' AND estado_turno = 'Confirmado'",
        [MEDICO, F2]
    );
    chequear('ninguna de las 5 genero turnos superpuestos', Number(unico[0].c) === 1, 'confirmados: ' + unico[0].c);


    // ------------------------------------------------------------
    console.log('\n=== SC-002: CANCELACION DE TURNOS ===');

    r = await pedir('PATCH', `/api/turnos/${tA}/cancelar`, {});
    chequear('cancela un turno valido (200)', r.status === 200, 'status ' + r.status + ' ' + JSON.stringify(r.body).slice(0, 200));

    const estado = await sql('SELECT estado_turno FROM turno WHERE id_turno = ?', [tA]);
    chequear('el estado quedo Cancelado en la base', estado[0].estado_turno === 'Cancelado', estado[0].estado_turno);

    r = await pedir('PATCH', `/api/turnos/${tA}/cancelar`, {});
    chequear('rechaza cancelar un turno ya cancelado (409)', r.status === 409, 'status ' + r.status + ' ' + JSON.stringify(r.body).slice(0, 150));

    r = await pedir('PATCH', '/api/turnos/999999/cancelar', {});
    chequear('cancelar un turno inexistente da 404', r.status === 404);

    // El horario liberado tiene que poder volver a usarse
    r = await pedir('POST', '/api/turnos', turno(P4, '08:00', F2));
    chequear('el horario liberado se puede reutilizar (201)', r.status === 201, 'status ' + r.status + ' ' + JSON.stringify(r.body).slice(0, 200));
    const reutilizado = r.body && r.body.id_turno;

    // ---- Prueba de concurrencia: dos cancelaciones a la vez ----
    const dobles = await Promise.all([
        pedir('PATCH', `/api/turnos/${reutilizado}/cancelar`, {}),
        pedir('PATCH', `/api/turnos/${reutilizado}/cancelar`, {})
    ]);
    const okCancel = dobles.filter(x => x.status === 200).length;
    const noCancel = dobles.filter(x => x.status === 409).length;
    chequear('dos cancelaciones simultaneas: pasa una sola', okCancel === 1 && noCancel === 1,
        dobles.map(x => x.status).join(' / '));


    // ------------------------------------------------------------
    console.log('\n=== SC-003: BLOQUEO DE AGENDA ===');

    r = await pedir('POST', '/api/turnos/lote', {
        turnos: [turno(P1, '09:00', FB1), turno(P2, '10:00', FB1), turno(P3, '09:00', FB2)]
    });
    chequear('carga 3 turnos dentro del periodo a bloquear', r.status === 201 && r.body.procesadas === 3, 'status ' + r.status);

    r = await pedir('GET', `/api/agenda/afectados?matricula=${MEDICO}&desde=${FB1}&hasta=${FB2}`);
    chequear('la vista previa lista los 3 turnos afectados', r.status === 200 && r.body.cantidad === 3,
        'status ' + r.status + ' cantidad ' + (r.body && r.body.cantidad));

    r = await pedir('POST', '/api/agenda/bloqueos', {
        matricula_medico: MEDICO, fecha_desde: FB1, fecha_hasta: FB2, motivo: 'Licencia medica'
    });
    chequear('bloquea la agenda (201)', r.status === 201, 'status ' + r.status + ' ' + JSON.stringify(r.body).slice(0, 200));
    chequear('informa los 3 turnos cancelados', r.body && r.body.turnos_cancelados === 3, JSON.stringify(r.body));
    const idBloqueo = r.body && r.body.id_bloqueo;

    const activos = await sql(
        "SELECT COUNT(*) c FROM turno WHERE matricula_medico = ? AND fecha_turno BETWEEN ? AND ? AND estado_turno <> 'Cancelado'",
        [MEDICO, FB1, FB2]
    );
    chequear('no quedan turnos activos en el periodo', Number(activos[0].c) === 0, 'activos: ' + activos[0].c);

    const conMotivo = await sql(
        "SELECT COUNT(*) c FROM turno WHERE matricula_medico = ? AND fecha_turno BETWEEN ? AND ? AND motivo_cancelacion LIKE 'Agenda bloqueada:%'",
        [MEDICO, FB1, FB2]
    );
    chequear('los turnos cancelados guardan el motivo del bloqueo', Number(conMotivo[0].c) === 3, 'con motivo: ' + conMotivo[0].c);

    r = await pedir('POST', '/api/turnos', turno(P4, '12:00', FB1));
    chequear('no se puede asignar un turno en el periodo bloqueado (400)',
        r.status === 400 && JSON.stringify(r.body).includes('agenda bloqueada'),
        'status ' + r.status + ' ' + JSON.stringify(r.body).slice(0, 200));

    r = await pedir('POST', '/api/turnos/lote', { turnos: [turno(P4, '13:00', FB1)] });
    chequear('la carga masiva tambien respeta el bloqueo', r.status === 400, 'status ' + r.status);

    r = await pedir('GET', '/api/agenda/bloqueos');
    chequear('lista los bloqueos cargados', r.status === 200 && Array.isArray(r.body) && r.body.length >= 1, 'status ' + r.status);

    r = await pedir('POST', '/api/agenda/bloqueos', {
        matricula_medico: MEDICO, fecha_desde: FB2, fecha_hasta: FB1, motivo: 'fechas al reves'
    });
    chequear('rechaza fecha_desde posterior a fecha_hasta (400)', r.status === 400, 'status ' + r.status);

    r = await pedir('POST', '/api/agenda/bloqueos', {
        matricula_medico: 99999, fecha_desde: FB1, fecha_hasta: FB2, motivo: 'medico inexistente'
    });
    chequear('rechaza bloquear un medico inexistente (400)', r.status === 400, 'status ' + r.status);

    if (tokenPaciente) {
        r = await pedir('POST', '/api/agenda/bloqueos', {
            matricula_medico: MEDICO, fecha_desde: FB1, fecha_hasta: FB2, motivo: 'sin permiso'
        }, tokenPaciente);
        chequear('un paciente no puede bloquear agendas (403)', r.status === 403, 'status ' + r.status);
    }

    r = await pedir('DELETE', `/api/agenda/bloqueos/${idBloqueo}`);
    chequear('levanta el bloqueo (200)', r.status === 200, 'status ' + r.status);

    r = await pedir('POST', '/api/turnos', turno(P4, '12:00', FB1));
    chequear('con el bloqueo levantado se puede volver a asignar (201)', r.status === 201, 'status ' + r.status + ' ' + JSON.stringify(r.body).slice(0, 200));


    // ------------------------------------------------------------
    console.log('\n=== LISTAS DE LOS FORMULARIOS ===');

    r = await pedir('GET', '/api/catalogos');
    chequear('devuelve medicos, practicas y pacientes', r.status === 200
        && Array.isArray(r.body.medicos) && r.body.medicos.length > 0
        && Array.isArray(r.body.practicas) && r.body.practicas.length > 0
        && Array.isArray(r.body.pacientes) && r.body.pacientes.length > 0,
        'status ' + r.status);

    chequear('cada medico trae las practicas que tiene habilitadas',
        r.status === 200 && r.body.medicos.every(m => Array.isArray(m.practicas)),
        JSON.stringify(r.body && r.body.medicos && r.body.medicos[0]));

    if (tokenPaciente) {
        r = await pedir('GET', '/api/catalogos', null, tokenPaciente);
        chequear('un paciente no accede a las listas (403)', r.status === 403, 'status ' + r.status);
    }

    // ------------------------------------------------------------
    console.log('\n=== SEGURIDAD ===');

    r = await pedir('GET', '/api/agenda/bloqueos', null, null);
    chequear('sin token no se entra a /api/agenda (401)', r.status === 401, 'status ' + r.status);


    console.log('\n======================================');
    console.log(`RESULTADO:  ${ok} OK   ${fallo} FALLAS`);
    console.log('======================================\n');

    // Registro de la corrida, para adjuntar como evidencia de pruebas
    const registro = detalle
        .map(d => `${d.ok ? '[OK]   ' : '[FALLA]'} ${d.nombre}${d.ok ? '' : '  -> ' + d.extra}`)
        .join('\n');

    require('fs').writeFileSync(
        path.join(__dirname, '..', 'entregables', 'evidencias-pruebas.txt'),
        `Bateria de pruebas de las solicitudes de cambio del final\n` +
        `Corrida: ${new Date().toLocaleString('es-AR')}\n\n${registro}\n\n` +
        `RESULTADO: ${ok} OK, ${fallo} fallas\n`,
        'utf8'
    );

    process.exit(fallo === 0 ? 0 : 1);
})();

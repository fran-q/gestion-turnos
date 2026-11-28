// ============================================================
// catalogoService.js
// Listas que necesitan los formularios del panel: médicos,
// prácticas y pacientes. Son datos de referencia, solo lectura.
// ============================================================

const db = require('../config/database');


// Médicos con el listado de prácticas que tiene habilitadas cada uno.
// Se devuelven como texto separado por comas y se parten en el
// controller, para no hacer una consulta por médico.
async function medicos() {
    const [filas] = await db.query(
        `SELECT m.matricula_medico,
                m.apellido_medico,
                m.nombre_medico,
                GROUP_CONCAT(pm.id_practica) AS practicas
         FROM medico m
         LEFT JOIN practica_medico pm ON m.matricula_medico = pm.matricula_medico
         GROUP BY m.matricula_medico, m.apellido_medico, m.nombre_medico
         ORDER BY m.apellido_medico, m.nombre_medico`
    );

    return filas;
}


async function practicas() {
    const [filas] = await db.query(
        `SELECT p.id_practica, p.nombre_practica, p.duracion, s.nombre_servicio
         FROM practica p
         JOIN servicio s ON p.id_servicio = s.id_servicio
         ORDER BY s.nombre_servicio, p.nombre_practica`
    );

    return filas;
}


async function pacientes() {
    const [filas] = await db.query(
        `SELECT dni_paciente, apellido_paciente, nombre_paciente
         FROM paciente
         ORDER BY apellido_paciente, nombre_paciente`
    );

    return filas;
}


module.exports = { medicos, practicas, pacientes };

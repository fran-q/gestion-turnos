// ============================================================
// catalogoController.js
// Devuelve en un solo pedido las listas que llenan los <select>
// del panel, así el frontend no hace tres llamadas distintas.
// ============================================================

const catalogoService = require('../services/catalogoService');


async function obtenerCatalogos(req, res) {
    try {
        const medicos = await catalogoService.medicos();
        const practicas = await catalogoService.practicas();
        const pacientes = await catalogoService.pacientes();

        res.json({
            // A cada nombre se le agrega su identificador: hay personas
            // que figuran como paciente y como médico con el mismo nombre,
            // y así se ve de cuál se trata.
            //
            // La lista de prácticas viene como texto de la base;
            // se convierte a números para que el navegador la use directo
            medicos: medicos.map(function (medico) {
                return {
                    matricula_medico: medico.matricula_medico,
                    nombre: `${medico.apellido_medico}, ${medico.nombre_medico} (mat. ${medico.matricula_medico})`,
                    practicas: medico.practicas
                        ? medico.practicas.split(',').map(Number)
                        : []
                };
            }),

            practicas: practicas.map(function (practica) {
                return {
                    id_practica: practica.id_practica,
                    nombre: `${practica.nombre_practica} (${practica.duracion} min)`,
                    servicio: practica.nombre_servicio
                };
            }),

            pacientes: pacientes.map(function (paciente) {
                return {
                    dni_paciente: paciente.dni_paciente,
                    nombre: `${paciente.apellido_paciente}, ${paciente.nombre_paciente} (DNI ${paciente.dni_paciente})`
                };
            })
        });

    } catch (error) {
        console.error(error);
        res.status(500).json({
            error: 'Error al obtener las listas del formulario'
        });
    }
}


module.exports = { obtenerCatalogos };

// ============================================================
// bloqueoValidator.js
// Reglas que tiene que cumplir un bloqueo de agenda (SC-003).
// Mismo criterio que turnoValidator: devuelve la lista de errores
// y no sabe nada de HTTP.
// ============================================================

const FORMATO_FECHA = /^\d{4}-\d{2}-\d{2}$/;


// Devuelve los errores encontrados; lista vacía = datos correctos
function validarBloqueo(datos) {
    const errores = [];

    const {
        matricula_medico,
        fecha_desde,
        fecha_hasta,
        motivo
    } = datos;

    if (!matricula_medico) {
        errores.push('matricula_medico es obligatorio');
    }

    if (!fecha_desde) {
        errores.push('fecha_desde es obligatorio');
    } else if (!FORMATO_FECHA.test(fecha_desde)) {
        errores.push('fecha_desde debe tener el formato AAAA-MM-DD');
    }

    if (!fecha_hasta) {
        errores.push('fecha_hasta es obligatorio');
    } else if (!FORMATO_FECHA.test(fecha_hasta)) {
        errores.push('fecha_hasta debe tener el formato AAAA-MM-DD');
    }

    // Como son AAAA-MM-DD, se pueden comparar como texto
    if (FORMATO_FECHA.test(fecha_desde) && FORMATO_FECHA.test(fecha_hasta) && fecha_desde > fecha_hasta) {
        errores.push('fecha_desde no puede ser posterior a fecha_hasta');
    }

    if (!motivo || String(motivo).trim() === '') {
        errores.push('motivo es obligatorio');
    } else if (String(motivo).length > 200) {
        errores.push('motivo no puede superar los 200 caracteres');
    }

    return errores;
}


module.exports = { validarBloqueo };

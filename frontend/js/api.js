// ============================================================
// api.js
// Reúne todas las llamadas al backend. Es el único archivo del
// frontend que usa fetch: las pantallas llaman a estas funciones
// y no se enteran de URLs ni de headers.
// ============================================================

const API_URL = 'http://localhost:3000/api';


// Devuelve los datos del usuario y el token si las credenciales sirven
async function iniciarSesion(email, password) {
    const respuesta = await fetch(`${API_URL}/auth/login`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            email: email,
            password: password
        })
    });

    const datos = await respuesta.json();

    if (!respuesta.ok) {
        throw new Error(datos.error || 'No se pudo iniciar sesión');
    }

    return datos;
}


// Las dos altas cambian solo la ruta, así que comparten el envío
async function registrarPaciente(datos) {
    return enviarRegistro('/auth/registro/paciente', datos);
}


async function registrarMedico(datos) {
    return enviarRegistro('/auth/registro/medico', datos);
}


async function enviarRegistro(ruta, datos) {
    const respuesta = await fetch(`${API_URL}${ruta}`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json'
        },
        body: JSON.stringify(datos)
    });

    const resultado = await respuesta.json();

    if (!respuesta.ok) {
        throw new Error(resultado.error || 'No se pudo completar el registro');
    }

    return resultado;
}


// Activa la cuenta con el token que venía en el enlace del correo
async function verificarEmail(token) {
    const respuesta = await fetch(
        `${API_URL}/auth/verificar-email?token=${encodeURIComponent(token)}`
    );

    const resultado = await respuesta.json();

    if (!respuesta.ok) {
        throw new Error(resultado.error || 'No se pudo verificar el correo');
    }

    return resultado;
}


// ============================================================
// Llamadas con sesión
// Todas mandan el token en el header y tratan los errores igual,
// así que comparten este ayudante.
// ============================================================
async function llamarApi(metodo, ruta, token, cuerpo = null) {
    const respuesta = await fetch(`${API_URL}${ruta}`, {
        method: metodo,
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
        },
        body: cuerpo ? JSON.stringify(cuerpo) : undefined
    });

    // El token vencido se marca aparte para que la pantalla mande al login
    if (respuesta.status === 401) {
        const error = new Error('Tu sesión venció. Iniciá sesión de nuevo.');
        error.sesionInvalida = true;
        throw error;
    }

    const datos = await respuesta.json();

    if (!respuesta.ok) {
        // El backend puede responder un error suelto o una lista de errores
        const mensaje = datos.errores
            ? datos.errores.join(' · ')
            : (datos.error || 'La operación no se pudo completar');

        const error = new Error(mensaje);
        error.datos = datos;          // la carga masiva necesita el detalle por fila
        throw error;
    }

    return datos;
}


// Trae los turnos; los filtros son opcionales y van por querystring
async function obtenerTurnos(token, filtros = {}) {
    const parametros = new URLSearchParams();

    // Los filtros vacíos no se mandan, para no ensuciar la URL
    for (const [clave, valor] of Object.entries(filtros)) {
        if (valor) parametros.append(clave, valor);
    }

    const consulta = parametros.toString();

    return llamarApi('GET', consulta ? `/turnos?${consulta}` : '/turnos', token);
}


// Listas para los <select> de los formularios del panel
async function obtenerCatalogos(token) {
    return llamarApi('GET', '/catalogos', token);
}


// ---- SC-001 y SC-002: confirmar y cancelar ----
async function confirmarTurno(token, idTurno, matriculaMedico) {
    return llamarApi('PATCH', `/turnos/${idTurno}/confirmar`, token, {
        medico_confirmacion: matriculaMedico
    });
}


async function cancelarTurno(token, idTurno) {
    return llamarApi('PATCH', `/turnos/${idTurno}/cancelar`, token, {});
}


// ---- SC-004: carga masiva ----
async function crearTurnosEnLote(token, turnos) {
    return llamarApi('POST', '/turnos/lote', token, { turnos });
}


// ---- SC-003: bloqueo de agenda ----
async function verTurnosAfectados(token, matricula, desde, hasta) {
    const parametros = new URLSearchParams({ matricula, desde, hasta });

    return llamarApi('GET', `/agenda/afectados?${parametros.toString()}`, token);
}


async function bloquearAgenda(token, datos) {
    return llamarApi('POST', '/agenda/bloqueos', token, datos);
}


async function obtenerBloqueos(token) {
    return llamarApi('GET', '/agenda/bloqueos', token);
}


async function quitarBloqueo(token, idBloqueo) {
    return llamarApi('DELETE', `/agenda/bloqueos/${idBloqueo}`, token);
}

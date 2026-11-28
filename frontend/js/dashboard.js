// ============================================================
// dashboard.js
// Maneja el panel: controla que haya sesión, adapta la pantalla al
// perfil del usuario, mueve el menú y arma la tabla de turnos.
// ============================================================

const token = sessionStorage.getItem('token');


// Nombres de los roles, según la tabla rol
const NOMBRE_ROL = {
    1: 'Administrador',
    2: 'Médico',
    3: 'Paciente'
};


// Los turnos se piden una sola vez, no en cada clic del menú
let turnosCargados = false;


if (!token) {
    // Sin token no hay nada que mostrar: de vuelta al login
    window.location.href = '../index.html';

} else {
    mostrarUsuario();
    adaptarAlPerfil();
    prepararCerrarSesion();
    prepararMenu();
    prepararFiltros();
    prepararAccionesTurnos();

    // La carga de turnos y los bloqueos son pantallas de administración:
    // para los otros perfiles ni siquiera se preparan
    if (Number(usuarioActual().id_rol) === 1) {
        prepararCarga();
        prepararBloqueos();
    }
}


// Ajusta la pantalla al rol. Es comodidad: el control de verdad lo hace el backend.
function adaptarAlPerfil() {
    const rol = Number(usuarioActual().id_rol);

    const titulo = {
        1: 'Panel principal',
        2: 'Turnos de mi servicio',
        3: 'Mis turnos'
    };

    document.querySelector('.encabezado h1').textContent =
        titulo[rol] || 'Panel principal';

    // Un paciente ve solo los suyos, así que el buscador no le sirve
    if (rol === 3) {
        document.getElementById('filtroTexto').closest('div').classList.add('oculta');
    }

    // La carga masiva y los bloqueos son de administración.
    // El backend igual los rechaza: esto es solo para no mostrarlos.
    if (rol !== 1) {
        document.getElementById('menuCarga').classList.add('oculta');
        document.getElementById('menuAgenda').classList.add('oculta');
    }
}


// Datos del usuario que guardó el login
function usuarioActual() {
    try {
        return JSON.parse(sessionStorage.getItem('usuario')) || {};
    } catch (error) {
        return {};
    }
}


// Conecta el formulario de filtros con la recarga de la tabla
function prepararFiltros() {
    const formulario = document.getElementById('filtros');

    formulario.addEventListener('submit', function (evento) {
        evento.preventDefault();
        cargarTurnos(filtrosActuales());
    });

    document.getElementById('limpiarFiltros').addEventListener('click', function () {
        formulario.reset();
        cargarTurnos();
    });
}


function filtrosActuales() {
    return {
        fecha: document.getElementById('filtroFecha').value,
        estado: document.getElementById('filtroEstado').value,
        texto: document.getElementById('filtroTexto').value.trim()
    };
}


// Hace que los enlaces del menú alternen las secciones
function prepararMenu() {
    const enlaces = document.querySelectorAll('#menu a[data-seccion]');

    enlaces.forEach(function (enlace) {
        enlace.addEventListener('click', function (evento) {
            evento.preventDefault();
            mostrarSeccion(enlace.dataset.seccion);
        });
    });

    // Al entrar se muestra Inicio
    mostrarSeccion('inicio');
}


function mostrarSeccion(nombre) {
    // Deja visible solo la sección elegida
    document.querySelectorAll('section[data-seccion]').forEach(function (seccion) {
        seccion.classList.toggle('oculta', seccion.dataset.seccion !== nombre);
    });

    // Y marca cuál es el enlace activo
    document.querySelectorAll('#menu a[data-seccion]').forEach(function (enlace) {
        enlace.classList.toggle('activo', enlace.dataset.seccion === nombre);
    });

    if (nombre === 'turnos' && !turnosCargados) {
        turnosCargados = true;
        cargarTurnos();
    }

    if (nombre === 'agenda') {
        cargarBloqueos();
    }
}


// Muestra el email y el rol en el encabezado
function mostrarUsuario() {
    const datosUsuario = document.getElementById('datosUsuario');

    let usuario = {};

    try {
        usuario = JSON.parse(sessionStorage.getItem('usuario')) || {};
    } catch (error) {
        usuario = {};
    }

    if (usuario.email) {
        datosUsuario.textContent =
            `${usuario.email} · ${NOMBRE_ROL[usuario.id_rol] || 'Rol ' + usuario.id_rol}`;
    } else {
        datosUsuario.textContent = 'Sesión iniciada correctamente';
    }
}


// Borra la sesión y vuelve al login
function prepararCerrarSesion() {
    const botonCerrarSesion = document.getElementById('cerrarSesion');

    botonCerrarSesion.addEventListener('click', function () {
        sessionStorage.removeItem('token');
        sessionStorage.removeItem('usuario');
        window.location.href = '../index.html';
    });
}


// Pide los turnos a la API y los dibuja en la tabla
async function cargarTurnos(filtros = {}) {
    const contenedor = document.getElementById('listaTurnos');

    contenedor.innerHTML = '<p class="cargando">Cargando turnos...</p>';

    try {
        const turnos = await obtenerTurnos(token, filtros);

        if (turnos.length === 0) {
            contenedor.innerHTML = '<p class="sin-datos">No se encontraron turnos con esos criterios.</p>';
            return;
        }

        contenedor.innerHTML = `
            <p class="resumen">${turnos.length} turnos registrados</p>
            <p id="mensajeTurno" class="mensaje oculta"></p>
            <div class="tabla-scroll">
                <table class="tabla-turnos">
                    <thead>
                        <tr>
                            <th>Fecha</th>
                            <th>Hora</th>
                            <th>Paciente</th>
                            <th>Práctica</th>
                            <th>Servicio</th>
                            <th>Médico</th>
                            <th>Estado</th>
                            <th>Acciones</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${turnos.map(armarFila).join('')}
                    </tbody>
                </table>
            </div>
        `;

    } catch (error) {
        // Si la sesión venció, no se muestra error: se vuelve al login
        if (error.sesionInvalida) {
            sessionStorage.removeItem('token');
            sessionStorage.removeItem('usuario');
            window.location.href = '../index.html';
            return;
        }

        // Si falló, se permite reintentar al volver a la sección
        turnosCargados = false;

        contenedor.innerHTML = `<p class="error-carga">${escaparHtml(error.message)}</p>`;
        console.error(error);
    }
}


function armarFila(turno) {
    // La fecha llega como timestamp y la hora con segundos: se formatean acá
    const fecha = new Date(turno.fecha_turno).toLocaleDateString('es-AR');
    const hora = String(turno.hora_turno).slice(0, 5);

    const paciente = `${turno.apellido_paciente}, ${turno.nombre_paciente}`;

    // Los turnos vencidos se muestran atenuados
    const claseFila = Number(turno.ya_paso) === 1 ? 'pasado' : '';

    // El estado se pasa a clase CSS para pintarlo con color
    const claseEstado = String(turno.estado_turno).toLowerCase();

    // Si el turno se cancelo por un bloqueo, el motivo se muestra
    // debajo del estado: es lo que pide registrar la SC-003
    const motivo = turno.motivo_cancelacion
        ? `<small class="motivo">${escaparHtml(turno.motivo_cancelacion)}</small>`
        : '';

    const medico = turno.apellido_medico
        ? `${turno.apellido_medico} (${turno.matricula_medico})`
        : '-';

    return `
        <tr class="${claseFila}">
            <td>${escaparHtml(fecha)}</td>
            <td>${escaparHtml(hora)}</td>
            <td>${escaparHtml(paciente)}</td>
            <td>${escaparHtml(turno.nombre_practica)}</td>
            <td>${escaparHtml(turno.nombre_servicio)}</td>
            <td>${escaparHtml(medico)}</td>
            <td><span class="estado ${claseEstado}">${escaparHtml(turno.estado_turno)}</span>${motivo}</td>
            <td class="acciones">${botones(turno)}</td>
        </tr>
    `;
}


// ============================================================
// SC-001 y SC-002 — Confirmar y cancelar desde la tabla
// ============================================================

// Botones que se muestran en cada fila, según el estado del turno
function botones(turno) {
    // Un turno pasado o ya cancelado no admite acciones
    if (Number(turno.ya_paso) === 1 || turno.estado_turno === 'Cancelado') {
        return '<span class="sin-acciones">-</span>';
    }

    const confirmar = turno.estado_turno === 'Reservado'
        ? `<button type="button" class="chico" data-accion="confirmar" data-id="${turno.id_turno}" data-medico="${turno.matricula_medico}">Confirmar</button>`
        : '';

    return `${confirmar}
        <button type="button" class="chico secundario" data-accion="cancelar" data-id="${turno.id_turno}">Cancelar</button>`;
}


// Un solo listener para toda la tabla: los botones se crean y se
// destruyen cada vez que se redibuja, así que conviene escuchar arriba
function prepararAccionesTurnos() {
    const contenedor = document.getElementById('listaTurnos');

    contenedor.addEventListener('click', async function (evento) {
        const boton = evento.target.closest('button[data-accion]');
        if (!boton) return;

        boton.disabled = true;

        try {
            let respuesta;

            if (boton.dataset.accion === 'confirmar') {
                respuesta = await confirmarTurno(token, boton.dataset.id, boton.dataset.medico);
            } else {
                respuesta = await cancelarTurno(token, boton.dataset.id);
            }

            // Se recarga para que la fila quede con el estado nuevo
            await cargarTurnos(filtrosActuales());
            avisar('mensajeTurno', respuesta.mensaje, true);

        } catch (error) {
            if (error.sesionInvalida) return volverAlLogin();

            // Acá aparece el rechazo del backend: por ejemplo, que el
            // médico ya tenga ese horario confirmado (SC-001)
            avisar('mensajeTurno', error.message, false);
            boton.disabled = false;
        }
    });
}


// ============================================================
// SC-004 — Carga masiva
// ============================================================

// Listas de médicos, prácticas y pacientes. Se piden una sola vez
// al entrar y sirven para llenar todos los <select> del panel.
let catalogos = { medicos: [], practicas: [], pacientes: [] };


async function prepararCarga() {
    try {
        catalogos = await obtenerCatalogos(token);
    } catch (error) {
        if (error.sesionInvalida) return volverAlLogin();

        // Sin las listas no se puede cargar nada, así que se avisa
        avisar('resultadoCarga', 'No se pudieron cargar las listas de médicos y pacientes.', false);
        return;
    }

    llenarSelectDeMedicos();

    // Arranca con un turno. Con "Agregar otro turno" se suman filas
    // y la carga pasa a ser masiva, pero sigue siendo una sola operación.
    agregarFilaCarga();

    document.getElementById('agregarFila').addEventListener('click', agregarFilaCarga);

    document.getElementById('formCarga').addEventListener('submit', function (evento) {
        evento.preventDefault();
        guardarCargaMasiva();
    });

    // Al cambiar el médico de una fila, se rearman sus prácticas:
    // cada profesional tiene habilitadas solo algunas
    document.getElementById('filasCarga').addEventListener('change', function (evento) {
        if (evento.target.dataset.campo !== 'matricula_medico') return;

        const fila = evento.target.closest('tr');
        const practicas = fila.querySelector('[data-campo="id_practica"]');

        practicas.innerHTML = opcionesDePractica(evento.target.value);
    });

    // Quitar una fila: mismo criterio que la tabla de turnos
    document.getElementById('filasCarga').addEventListener('click', function (evento) {
        if (evento.target.dataset.accion !== 'borrarFila') return;

        const filas = document.querySelectorAll('#filasCarga tr');

        // Siempre tiene que quedar al menos una
        if (filas.length > 1) {
            evento.target.closest('tr').remove();
            renumerarFilas();
        }
    });
}


// Opciones del select de pacientes
function opcionesDePaciente() {
    const opciones = catalogos.pacientes.map(function (paciente) {
        return `<option value="${paciente.dni_paciente}">${escaparHtml(paciente.nombre)}</option>`;
    });

    return '<option value="">Elegí un paciente</option>' + opciones.join('');
}


// Opciones del select de médicos
function opcionesDeMedico() {
    const opciones = catalogos.medicos.map(function (medico) {
        return `<option value="${medico.matricula_medico}">${escaparHtml(medico.nombre)}</option>`;
    });

    return '<option value="">Elegí un médico</option>' + opciones.join('');
}


// Prácticas habilitadas para ese médico, según practica_medico
function opcionesDePractica(matricula) {
    const medico = catalogos.medicos.find(function (m) {
        return String(m.matricula_medico) === String(matricula);
    });

    if (!medico) {
        return '<option value="">Elegí primero el médico</option>';
    }

    const opciones = catalogos.practicas
        .filter(function (practica) {
            return medico.practicas.includes(practica.id_practica);
        })
        .map(function (practica) {
            return `<option value="${practica.id_practica}">${escaparHtml(practica.nombre)}</option>`;
        });

    return '<option value="">Elegí una práctica</option>' + opciones.join('');
}


function agregarFilaCarga() {
    const fila = document.createElement('tr');

    fila.innerHTML = `
        <td class="numero"></td>
        <td><input type="date" data-campo="fecha_turno"></td>
        <td><input type="time" data-campo="hora_turno"></td>
        <td><select data-campo="dni_paciente">${opcionesDePaciente()}</select></td>
        <td><select data-campo="matricula_medico">${opcionesDeMedico()}</select></td>
        <td><select data-campo="id_practica">${opcionesDePractica(null)}</select></td>
        <td><button type="button" class="chico secundario" data-accion="borrarFila">Quitar</button></td>
    `;

    document.getElementById('filasCarga').appendChild(fila);
    renumerarFilas();
}


// El número de fila es el que informa el backend cuando algo falla
function renumerarFilas() {
    document.querySelectorAll('#filasCarga tr').forEach(function (fila, indice) {
        fila.querySelector('.numero').textContent = indice + 1;
    });
}


// Junta las filas del formulario y las deja listas para enviar
function leerFilasCarga() {
    const turnos = [];

    document.querySelectorAll('#filasCarga tr').forEach(function (fila) {
        const turno = {
            medio_solicitado: 'Web',
            estado_turno: 'Reservado'
        };

        let vacia = true;

        // Entran los input y los select por igual
        fila.querySelectorAll('[data-campo]').forEach(function (campo) {
            turno[campo.dataset.campo] = campo.value;
            if (campo.value) vacia = false;
        });

        // Las filas que quedaron sin tocar no se envían
        if (!vacia) turnos.push(turno);
    });

    return turnos;
}


async function guardarCargaMasiva() {
    const turnos = leerFilasCarga();
    const contenedor = document.getElementById('resultadoCarga');

    if (turnos.length === 0) {
        contenedor.innerHTML = '<p class="mensaje error">Completá al menos una fila.</p>';
        return;
    }

    contenedor.innerHTML = '<p class="cargando">Guardando...</p>';

    try {
        const respuesta = await crearTurnosEnLote(token, turnos);

        contenedor.innerHTML = `
            <p class="mensaje ok">
                ${escaparHtml(respuesta.mensaje)}
                (enviadas ${respuesta.recibidas}, guardadas ${respuesta.procesadas})
            </p>
        `;

        // La tabla de turnos quedó vieja: se vuelve a pedir al entrar
        turnosCargados = false;

    } catch (error) {
        if (error.sesionInvalida) return volverAlLogin();

        // El backend devuelve qué fila falló y por qué
        const rechazadas = (error.datos && error.datos.rechazadas) || [];

        const detalle = rechazadas.map(function (fila) {
            return `<li>Fila ${fila.fila}: ${escaparHtml(fila.errores.join(' · '))}</li>`;
        }).join('');

        contenedor.innerHTML = `
            <p class="mensaje error">No se guardó ningún turno: la carga se rechaza completa.</p>
            ${detalle ? `<ul class="errores">${detalle}</ul>` : ''}
        `;
    }
}


// ============================================================
// SC-003 — Bloqueo de agenda
// ============================================================

// El formulario de bloqueo usa la misma lista de médicos
function llenarSelectDeMedicos() {
    document.getElementById('bloqueoMedico').innerHTML = opcionesDeMedico();
}


function prepararBloqueos() {
    document.getElementById('verAfectados').addEventListener('click', mostrarAfectados);

    document.getElementById('formBloqueo').addEventListener('submit', function (evento) {
        evento.preventDefault();
        bloquear();
    });

    // Levantar un bloqueo desde la lista
    document.getElementById('listaBloqueos').addEventListener('click', async function (evento) {
        if (evento.target.dataset.accion !== 'levantar') return;

        // Levantar el bloqueo NO reactiva los turnos cancelados,
        // así que conviene avisarlo antes
        const seguro = window.confirm(
            'Se va a levantar el bloqueo. Los turnos que se cancelaron NO se reactivan: ' +
            'hay que volver a darlos de alta. ¿Continuar?'
        );

        if (!seguro) return;

        try {
            const respuesta = await quitarBloqueo(token, evento.target.dataset.id);

            avisar('resultadoBloqueo', respuesta.mensaje, true);
            cargarBloqueos();

        } catch (error) {
            if (error.sesionInvalida) return volverAlLogin();
            avisar('resultadoBloqueo', error.message, false);
        }
    });
}


function datosDelFormularioBloqueo() {
    return {
        matricula_medico: document.getElementById('bloqueoMedico').value,
        fecha_desde: document.getElementById('bloqueoDesde').value,
        fecha_hasta: document.getElementById('bloqueoHasta').value,
        motivo: document.getElementById('bloqueoMotivo').value.trim()
    };
}


// Vista previa: muestra qué turnos se cancelarían, sin tocar nada
async function mostrarAfectados() {
    const datos = datosDelFormularioBloqueo();
    const contenedor = document.getElementById('resultadoBloqueo');

    contenedor.innerHTML = '<p class="cargando">Consultando...</p>';

    try {
        const respuesta = await verTurnosAfectados(
            token, datos.matricula_medico, datos.fecha_desde, datos.fecha_hasta
        );

        if (respuesta.cantidad === 0) {
            contenedor.innerHTML = '<p class="mensaje ok">No hay turnos asignados en ese período.</p>';
            return;
        }

        const filas = respuesta.turnos.map(function (turno) {
            const fecha = new Date(turno.fecha_turno).toLocaleDateString('es-AR');
            const paciente = turno.apellido_paciente + ', ' + turno.nombre_paciente;

            return `<li>
                ${escaparHtml(fecha)} ${escaparHtml(String(turno.hora_turno).slice(0, 5))} ·
                ${escaparHtml(paciente)} · ${escaparHtml(turno.nombre_practica)}
                (${escaparHtml(turno.estado_turno)})
            </li>`;
        }).join('');

        contenedor.innerHTML = `
            <p class="mensaje aviso">
                Si confirmás el bloqueo se cancelan estos ${respuesta.cantidad} turnos:
            </p>
            <ul class="afectados">${filas}</ul>
        `;

    } catch (error) {
        if (error.sesionInvalida) return volverAlLogin();
        avisar('resultadoBloqueo', error.message, false);
    }
}


async function bloquear() {
    const datos = datosDelFormularioBloqueo();
    const contenedor = document.getElementById('resultadoBloqueo');

    contenedor.innerHTML = '<p class="cargando">Bloqueando...</p>';

    try {
        const respuesta = await bloquearAgenda(token, datos);

        contenedor.innerHTML = `
            <p class="mensaje ok">
                ${escaparHtml(respuesta.mensaje)}:
                se cancelaron ${respuesta.turnos_cancelados} turnos.
            </p>
        `;

        document.getElementById('formBloqueo').reset();
        cargarBloqueos();

        // La tabla de turnos quedó vieja: se vuelve a pedir al entrar
        turnosCargados = false;

    } catch (error) {
        if (error.sesionInvalida) return volverAlLogin();
        avisar('resultadoBloqueo', error.message, false);
    }
}


async function cargarBloqueos() {
    const contenedor = document.getElementById('listaBloqueos');

    contenedor.innerHTML = '<p class="cargando">Cargando bloqueos...</p>';

    try {
        const bloqueos = await obtenerBloqueos(token);

        if (bloqueos.length === 0) {
            contenedor.innerHTML = '<p class="sin-datos">No hay bloqueos cargados.</p>';
            return;
        }

        const filas = bloqueos.map(function (bloqueo) {
            const desde = new Date(bloqueo.fecha_desde).toLocaleDateString('es-AR');
            const hasta = new Date(bloqueo.fecha_hasta).toLocaleDateString('es-AR');
            const medico = `${bloqueo.apellido_medico} (${bloqueo.matricula_medico})`;

            return `
                <tr>
                    <td>${escaparHtml(medico)}</td>
                    <td>${escaparHtml(desde)}</td>
                    <td>${escaparHtml(hasta)}</td>
                    <td>${escaparHtml(bloqueo.motivo)}</td>
                    <td>${bloqueo.turnos_cancelados}</td>
                    <td class="acciones">
                        <button type="button" class="chico secundario" data-accion="levantar" data-id="${bloqueo.id_bloqueo}">Levantar</button>
                    </td>
                </tr>
            `;
        }).join('');

        contenedor.innerHTML = `
            <div class="tabla-scroll">
                <table class="tabla-turnos">
                    <thead>
                        <tr>
                            <th>Médico</th>
                            <th>Desde</th>
                            <th>Hasta</th>
                            <th>Motivo</th>
                            <th>Turnos cancelados</th>
                            <th></th>
                        </tr>
                    </thead>
                    <tbody>${filas}</tbody>
                </table>
            </div>
        `;

    } catch (error) {
        if (error.sesionInvalida) return volverAlLogin();
        contenedor.innerHTML = `<p class="error-carga">${escaparHtml(error.message)}</p>`;
    }
}


// ============================================================
// Ayudantes compartidos
// ============================================================

// Muestra el resultado de una operación en el contenedor indicado
function avisar(idContenedor, texto, salioBien) {
    const contenedor = document.getElementById(idContenedor);
    if (!contenedor) return;

    contenedor.innerHTML = `<p class="mensaje ${salioBien ? 'ok' : 'error'}">${escaparHtml(texto)}</p>`;
    contenedor.classList.remove('oculta');
}


function volverAlLogin() {
    sessionStorage.removeItem('token');
    sessionStorage.removeItem('usuario');
    window.location.href = '../index.html';
}


// Como la tabla se arma con innerHTML, el texto de la base se escapa antes
function escaparHtml(texto) {
    const div = document.createElement('div');
    div.textContent = texto ?? '';

    return div.innerHTML;
}

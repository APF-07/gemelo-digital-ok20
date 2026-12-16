'use strict';

// En este modo sólo el flujo ejecuta /step. Las pestañas consultan el último ciclo.
const campos = {
  dardo: 'mv_valvula',
  aire: 'sp_aire',
  alimentacion: 'q_in',
  consigna: 'consigna',
  ruido: 'ruido_sensor',
  perturbacion: 'perturbacion',
};
let editando = null;
let leyendo = false;
let enviando = false;
let revision = 0;
let avisoMando = '';

function habilitarMandos(habilitados) {
  for (const id of Object.keys(campos)) el(id).disabled = !habilitados;
  sincronizarMandos();
}

function aplicarMandos(mandos) {
  for (const [id, campo] of Object.entries(campos)) {
    if (id === editando) continue;
    const entrada = el(id);
    if (entrada.type === 'checkbox') entrada.checked = mandos[campo];
    else entrada.value = mandos[campo];
  }
}

function mostrarEnsayo(datos) {
  const tiempo = datos.muestra.t_sim;
  el('ensayo').disabled = datos.marcha || datos.reinicio || tiempo !== 0;
  const mensaje = el('progreso');
  if (datos.reinicio) {
    mensaje.textContent = 'Restableciendo la celda…';
  } else if (datos.ensayo) {
    mensaje.textContent = 'Ensayo en curso · ' + formato(tiempo) + ' de 20 s · Dardo al ' +
      datos.muestra.valvula_colas_pct + ' %';
  } else if (datos.resultado) {
    const { inicio, a10, a20 } = datos.resultado;
    mensaje.textContent = 'Ensayo completo · 52 % (' + formato(a10 - inicio, 2) +
      ' mm) · 75 % (' + formato(a20 - a10, 2) + ' mm) · CSV disponible en Tendencias';
  } else if (tiempo > 0) {
    mensaje.textContent = 'Para repetir el ensayo desde cero, restablece la celda.';
  } else {
    mensaje.textContent = 'Dardo al 52 % durante 10 s y al 75 % durante otros 10 s';
  }
}

function perderEnlace(error) {
  pausar();
  mostrarError(error);
  actualizarBotones();
  el('conexion').className = 'status failed';
  el('conexion').textContent = 'Enlace interrumpido';
  el('progreso').textContent = 'Esperando lecturas actuales';
  habilitarMandos(false);
  for (const id of ['ensayo', 'marcha', 'reiniciar']) el(id).disabled = true;
}

async function supervisar() {
  if (leyendo || enviando) return;
  leyendo = true;
  const anterior = revision;
  try {
    const datos = await consulta('/scada');
    if (revision !== anterior) return;
    if (!datos.conectado || !datos.muestra) {
      throw new Error(datos.error || 'Esperando la primera lectura de Node-RED.');
    }

    const actual = datos.muestra;
    // Recuperar los pasos intermedios tras recargar o volver de una pestaña inactiva.
    if (!estado || actual.t_sim < estado.t_sim || actual.t_sim > estado.t_sim + dt) {
      const historial = await consulta('/history');
      if (revision !== anterior) return;
      muestras = historial.filter(m => m.t_sim < actual.t_sim && m.t_sim >= actual.t_sim - 120);
    }
    limpiarError();
    if (avisoMando) {
      el('aviso').textContent = avisoMando;
      el('aviso').hidden = false;
    }
    el('conexion').className = 'status running';
    el('conexion').textContent = 'Node-RED conectado · Ciclo 500 ms';
    aplicarMandos(datos.mandos);
    habilitarMandos(!datos.ensayo && !datos.reinicio);
    if (ejecutando !== datos.marcha) {
      ejecutando = datos.marcha;
      if (ejecutando) fotograma = requestAnimationFrame(animar);
      else cancelAnimationFrame(fotograma);
    }
    if (estado?.t_sim !== actual.t_sim) guardarMuestra(actual);
    else graficas();
    actualizarBotones();
    el('marcha').disabled = datos.reinicio;
    el('reiniciar').disabled = datos.reinicio;
    mostrarEnsayo(datos);
  } catch (error) {
    if (revision === anterior) perderEnlace(error);
  } finally {
    leyendo = false;
  }
}

const ordenes = [];
async function enviar(orden) {
  ordenes.push(orden);
  if (enviando) return;
  enviando = true;
  revision++;
  avisoMando = '';
  try {
    while (ordenes.length) await consulta('/scada', ordenes.shift());
  } catch (error) {
    ordenes.length = 0;
    avisoMando = error.message;
    el('aviso').textContent = avisoMando;
    el('aviso').hidden = false;
  } finally {
    enviando = false;
    supervisar();
  }
}

for (const [id, campo] of Object.entries(campos)) {
  const entrada = el(id);
  // No sobrescribir la posición mientras el operador arrastra el deslizador.
  entrada.addEventListener('input', () => { editando = id; });
  entrada.addEventListener('change', () => {
    editando = null;
    const valor = entrada.type === 'checkbox' ? entrada.checked : Number(entrada.value);
    enviar({ accion: 'ajustar', campo, valor });
  });
  entrada.addEventListener('blur', () => { editando = null; });
}
el('marcha').addEventListener('click', () => enviar({ accion: ejecutando ? 'pausar' : 'iniciar' }));
el('reiniciar').addEventListener('click', () => enviar({ accion: 'restablecer' }));
el('ensayo').addEventListener('click', () => enviar({ accion: 'ensayo' }));
habilitarMandos(false);
supervisar();
setInterval(supervisar, 500);

'use strict';

const el = (id) => document.getElementById(id);
const dt = Number(document.body.dataset.dt);
const rebose = Number(document.body.dataset.rebose);
const control = {
  alimentacion: [0, 'm³/h'],
  aire: [1, 'Nm³/min'],
  dardo: [1, '%'],
  consigna: [0, 'mm'],
};
const series = [
  ['graf-pv', 'h_espuma_mm', 0, 500, 0, '#a96517'],
  ['graf-pulpa', 'h_pulpa', 1.5, 2.7, 1, '#14775f'],
  ['graf-qin', 'q_in', 120, 180, 0, '#3768a0'],
  ['graf-qair', 'q_air', 4, 9, 1, '#774e9b'],
];
const formato = (valor, decimales = 1) => valor.toLocaleString('es-PE', {
  minimumFractionDigits: decimales,
  maximumFractionDigits: decimales,
});
let muestras = [];
let estado = null;
let ejecutando = false;
let ocupado = false;
let fallo = false;
let temporizador;
let fotograma;
let siguientePaso = 0;

async function consulta(ruta, datos) {
  const opciones = datos === undefined ? {} : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(datos),
  };
  const respuesta = await fetch(ruta, { ...opciones, signal: AbortSignal.timeout(6000) });
  if (!respuesta.ok) {
    const problema = await respuesta.json().catch(() => ({}));
    throw new Error(problema.error || 'Respuesta HTTP ' + respuesta.status);
  }
  return respuesta.json();
}

function sincronizarMandos() {
  for (const [id, [decimales, unidad]] of Object.entries(control)) {
    el('o-' + id).value = formato(Number(el(id).value), decimales) + ' ' + unidad;
  }
  el('alimentacion').disabled = el('perturbacion').checked || el('perturbacion').disabled;
  if (el('perturbacion').checked) el('o-alimentacion').value = 'Automática';
  if (estado) {
    el('error').textContent = 'SP − PV ' + formato(Number(el('consigna').value) - estado.h_espuma_mm) + ' mm';
  }
}

function actualizarBotones() {
  const etiqueta = fallo ? 'Error de conexión' : (ejecutando ? 'En marcha' : 'En pausa');
  if (el('estado').textContent !== etiqueta) el('estado').textContent = etiqueta;
  el('estado').className = 'status' + (fallo ? ' failed' : (ejecutando ? ' running' : ''));
  el('marcha').textContent = ejecutando ? 'Pausar' : 'Iniciar simulación';
  el('marcha').disabled = !estado || (ocupado && !ejecutando);
  el('reiniciar').disabled = ocupado;
}

function mostrarError(error) {
  fallo = true;
  el('aviso').textContent = 'No se pudo actualizar la simulación. ' + error.message;
  el('aviso').hidden = false;
}

function limpiarError() {
  fallo = false;
  el('aviso').hidden = true;
}

function mostrar(muestra) {
  estado = muestra;
  el('pv').textContent = formato(muestra.h_espuma_mm);
  mostrarCambio(muestra);
  el('pulpa').textContent = formato(muestra.h_pulpa, 3);
  el('aparente').textContent = 'Nivel aparente ' + formato(muestra.h_aparente, 3) + ' m';
  el('q_in').textContent = formato(muestra.q_in);
  el('q_air').textContent = formato(muestra.q_air, 2);
  el('reloj').textContent = 't = ' + formato(muestra.t_sim) + ' s';
  el('colas').textContent = formato(muestra.q_out) + ' m³/h';
  el('concentrado').textContent = formato(muestra.q_concentrado) + ' m³/h';
  el('balance').textContent = formato(muestra.dh_dt_m_h, 3) + ' m/h';
  sincronizarMandos();
  graficas();
  dibujarCelda(performance.now());
}

function mostrarCambio(actual) {
  const indicador = el('cambio');
  const inicio = Math.max(muestras[0].t_sim, actual.t_sim - 10);
  const duracion = actual.t_sim - inicio;
  indicador.dataset.sentido = '';
  if (!duracion) {
    indicador.textContent = 'Variación · esperando otro paso';
    return;
  }
  // La API acepta pasos variables. Interpolar fija la ventana en tiempo simulado.
  const i = muestras.findIndex(m => m.t_sim >= inicio);
  const despues = muestras[i];
  const antes = muestras[Math.max(0, i - 1)];
  const fraccion = (inicio - antes.t_sim) / (despues.t_sim - antes.t_sim || 1);
  const inicial = antes.h_espuma_mm + fraccion * (despues.h_espuma_mm - antes.h_espuma_mm);
  const cambio = Number((actual.h_espuma_mm - inicial).toFixed(2));
  const sentido = cambio > 0 ? 'sube' : cambio < 0 ? 'baja' : 'estable';
  const etiqueta = { sube: '↑ Sube', baja: '↓ Baja', estable: '→ Estable' }[sentido];
  indicador.dataset.sentido = sentido;
  indicador.textContent = etiqueta + ' · ' + formato(Math.abs(cambio), 2) + ' mm en ' +
    formato(duracion, Number.isInteger(duracion) ? 0 : 1) + ' s';
}

function lienzo(id) {
  const canvas = el(id);
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  const escala = window.devicePixelRatio || 1;
  if (canvas.width !== Math.round(w * escala) || canvas.height !== Math.round(h * escala)) {
    canvas.width = Math.round(w * escala);
    canvas.height = Math.round(h * escala);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(escala, 0, 0, escala, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return { ctx, w, h };
}

function dibujarCelda(tiempo) {
  if (!estado) return;
  const { ctx, w } = lienzo('celda');
  const ancho = Math.min(310, w * 0.53);
  const izq = (w - ancho) / 2;
  const der = izq + ancho;
  const arriba = 31;
  const fondo = 211;
  const y = (nivel) => Math.max(arriba, fondo - nivel / rebose * (fondo - arriba));
  const aparente = y(estado.h_aparente);
  const pulpa = y(estado.h_pulpa);

  function trazo(puntos, color, grosor) {
    ctx.beginPath();
    ctx.moveTo(...puntos[0]);
    for (const punto of puntos.slice(1)) ctx.lineTo(...punto);
    ctx.lineWidth = grosor;
    ctx.strokeStyle = color;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }

  function texto(etiqueta, x, posicion, lado = 'left') {
    ctx.font = (w < 390 ? '10' : '12') + 'px "Segoe UI", sans-serif';
    ctx.fillStyle = '#d4e7ea';
    ctx.textAlign = lado;
    ctx.fillText(etiqueta, x, posicion);
  }

  const tanque = new Path2D();
  tanque.moveTo(izq, arriba);
  tanque.lineTo(der, arriba);
  tanque.lineTo(der, fondo - 29);
  tanque.lineTo(der - 18, fondo);
  tanque.lineTo(izq + 18, fondo);
  tanque.lineTo(izq, fondo - 29);
  tanque.closePath();
  const acero = ctx.createLinearGradient(0, arriba, 0, fondo);
  acero.addColorStop(0, '#d7e4e3');
  acero.addColorStop(0.12, '#6c9096');
  acero.addColorStop(0.83, '#506f78');
  acero.addColorStop(1, '#96aeb1');
  ctx.strokeStyle = acero;
  ctx.lineWidth = 8;
  ctx.lineJoin = 'round';
  ctx.stroke(tanque);
  ctx.save();
  ctx.clip(tanque);
  ctx.fillStyle = '#efd28c';
  ctx.fillRect(izq, arriba, ancho, fondo - arriba);
  ctx.save();
  ctx.beginPath();
  ctx.rect(izq, arriba, ancho, aparente - arriba);
  ctx.clip();
  ctx.strokeStyle = '#b49452';
  ctx.lineWidth = 0.8;
  for (let i = 0; i < 55; i++) {
    ctx.beginPath();
    ctx.ellipse(izq + ((i * 73) % 251) * ancho / 251, arriba + (i * 7 % 34), 5 + i % 3, 3, 0, 0, 2 * Math.PI);
    ctx.stroke();
  }
  ctx.restore();
  ctx.fillStyle = '#8bcfc1';
  ctx.fillRect(izq, aparente, ancho, fondo - aparente);
  const gradiente = ctx.createLinearGradient(0, pulpa, 0, fondo);
  gradiente.addColorStop(0, '#278d88');
  gradiente.addColorStop(1, '#0b494e');
  ctx.fillStyle = gradiente;
  ctx.fillRect(izq, pulpa, ancho, fondo - pulpa);
  // Eje y rotor esquemáticos de la celda mecánica.
  const centro = (izq + der) / 2;
  trazo([[centro, arriba], [centro, fondo - 34]], '#aac9c8', 5);
  const fase = (ejecutando ? tiempo : fotogramaPausado) / 900;
  const ala = 14 + 10 * Math.abs(Math.cos(fase));
  trazo([[centro - ala, fondo - 40], [centro - 10, fondo - 32],
         [centro + 10, fondo - 32], [centro + ala, fondo - 40]], '#badad5', 5);
  for (let i = 0; i < 21; i++) {
    const velocidad = 0.005 * estado.q_air;
    const avance = ejecutando ? tiempo * velocidad : (fotogramaPausado * velocidad);
    const x = izq + 8 + (i * 61 % 211) / 211 * (ancho - 16);
    const techo = Math.max(aparente, arriba + 4);
    const recorrido = fondo - techo;
    const altura = fondo - ((i * 28 + avance) % recorrido);
    ctx.beginPath();
    ctx.arc(x, altura, 1.6 + (i % 4) * 0.6, 0, Math.PI * 2);
    ctx.strokeStyle = '#ddfff0b0';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.restore();

  ctx.lineWidth = 2;
  ctx.strokeStyle = '#b8d1cf';
  ctx.stroke(tanque);
  for (let nivel = 0.5; nivel <= 2.5; nivel += 0.5) {
    trazo([[izq + 1, y(nivel)], [izq + 8, y(nivel)]], '#b9dcd6', 1);
  }
  for (const borde of [izq, der]) {
    ctx.fillStyle = '#9bb8bc';
    ctx.fillRect(borde - 5, arriba - 3, 10, 7);
    ctx.fillRect(borde - 4, fondo - 50, 8, 5);
  }
  ctx.fillStyle = '#91a9ae';
  ctx.fillRect(centro - 3, arriba - 13, 6, 13);
  ctx.fillStyle = '#c9d9da';
  ctx.fillRect(centro - 14, arriba - 23, 28, 11);
  for (let i = -8; i <= 8; i += 4) {
    trazo([[centro + i, arriba - 22], [centro + i, arriba - 14]], '#586e74', 1);
  }
  const entrada = Math.max(7, izq - 77);
  const salida = Math.min(w - 7, der + 78);
  trazo([[entrada, 71], [izq, 71]], '#8cbfe8', 3);
  trazo([[izq - 8, 66], [izq, 71], [izq - 8, 76]], '#8cbfe8', 2);
  texto(w < 390 ? 'Entrada' : 'Alimentación', entrada, 61);
  trazo([[der, arriba + 8], [salida, arriba + 8], [salida, arriba + 19]], '#e7c16d', 2);
  texto('Concentrado', salida, arriba + 1, 'right');

  const xAire = izq + ancho * 0.33;
  const xColas = izq + ancho * 0.72;
  trazo([[entrada, 230], [xAire, 230], [xAire, fondo - 12]], '#56ae9a', 3);
  trazo([[xAire - 5, fondo - 7], [xAire, fondo - 12], [xAire + 5, fondo - 7]], '#56ae9a', 2);
  texto('Aire · FCV-102', entrada, 249);
  trazo([[xColas, fondo], [xColas, 230], [salida, 230]], '#b8d1cf', 3);
  trazo([[salida - 7, 225], [salida, 230], [salida - 7, 235]], '#b8d1cf', 2);
  // Símbolo de válvula sobre la línea de descarga.
  const valvulaX = (xColas + salida) / 2;
  trazo([[valvulaX - 7, 225], [valvulaX + 7, 235], [valvulaX + 7, 225],
         [valvulaX - 7, 235], [valvulaX - 7, 225]], '#b8d1cf', 1.5);
  trazo([[valvulaX, 230], [valvulaX, 219], [valvulaX + 5, 219]], '#b8d1cf', 2);
  texto('Colas · LCV-101', salida, 249, 'right');

  ctx.setLineDash([4, 4]);
  trazo([[der - 28, aparente], [der + 15, aparente]], '#fdf3b7', 1.5);
  ctx.setLineDash([]);
  texto('LIT-101', der + 6, Math.max(aparente + 15, 65));
}

let fotogramaPausado = 0;
const movimientoReducido = window.matchMedia('(prefers-reduced-motion: reduce)');

function animar(tiempo) {
  if (!ejecutando || movimientoReducido.matches) return;
  fotogramaPausado = tiempo;
  dibujarCelda(tiempo);
  fotograma = requestAnimationFrame(animar);
}

function graficas() {
  if (!estado) return;
  const primerTiempo = Math.max(0, estado.t_sim - 120);
  const ultimoTiempo = Math.max(30, estado.t_sim);
  const visibles = muestras.filter(m => m.t_sim >= primerTiempo);
  for (const [id, variable, base, tope, decimales, color] of series) {
    let minimo = base;
    let maximo = tope;
    const esEspuma = variable === 'h_espuma_mm';
    const consigna = Number(el('consigna').value);
    if (esEspuma && el('zoom').getAttribute('aria-pressed') === 'true') {
      const valores = visibles.map(m => m.h_espuma_mm);
      const bajo = Math.min(...valores);
      const alto = Math.max(...valores);
      const margen = Math.max(3, (alto - bajo) * 0.12);
      minimo = Math.max(base, 5 * Math.floor((bajo - margen) / 5));
      maximo = Math.min(tope, 5 * Math.ceil((alto + margen) / 5));
    }
    const consignaVisible = consigna >= minimo && consigna <= maximo;
    if (esEspuma) {
      el('escala').textContent = 'Escala ' + minimo + '–' + maximo + ' mm · Consigna ' +
        consigna + ' mm ' + (consignaVisible ? '(línea discontinua)' : '(fuera de escala)');
    }
    const { ctx, w, h } = lienzo(id);
    const izq = 37;
    const der = w - 13;
    const arriba = 12;
    const fondo = h - 22;
    const x = (t) => izq + (t - primerTiempo) * (der - izq) / (ultimoTiempo - primerTiempo);
    const y = (valor) => fondo - (valor - minimo) * (fondo - arriba) / (maximo - minimo);
    ctx.font = '10px Consolas, monospace';
    ctx.fillStyle = '#526762';
    ctx.textAlign = 'right';
    for (const valor of [minimo, (minimo + maximo) / 2, maximo]) {
      ctx.strokeStyle = '#dfebe5';
      ctx.beginPath();
      ctx.moveTo(izq, y(valor));
      ctx.lineTo(der, y(valor));
      ctx.stroke();
      const precision = esEspuma && !Number.isInteger(valor) ? 1 : decimales;
      ctx.fillText(formato(valor, precision), izq - 5, y(valor) + 3);
    }
    ctx.textAlign = 'left';
    ctx.fillText(formato(primerTiempo, 0) + ' s', izq, h - 5);
    ctx.textAlign = 'right';
    ctx.fillText(formato(ultimoTiempo, 0) + ' s', der, h - 5);

    if (esEspuma) {
      const divisiones = w < 500 ? 3 : 6;
      ctx.textAlign = 'center';
      for (let i = 1; i < divisiones; i++) {
        const t = primerTiempo + (ultimoTiempo - primerTiempo) * i / divisiones;
        ctx.strokeStyle = '#e5eae7';
        ctx.beginPath();
        ctx.moveTo(x(t), arriba);
        ctx.lineTo(x(t), fondo);
        ctx.stroke();
        ctx.fillText(formato(t, 0) + ' s', x(t), h - 5);
      }
      // El nuevo mando se aplica durante el intervalo que termina en la nueva muestra.
      for (let i = visibles.length - 1; i > 0; i--) {
        const anterior = visibles[i - 1];
        const apertura = visibles[i].valvula_colas_pct;
        if (apertura === anterior.valvula_colas_pct) continue;
        const marca = x(anterior.t_sim);
        ctx.strokeStyle = '#53737c';
        ctx.setLineDash([2, 3]);
        ctx.beginPath();
        ctx.moveTo(marca, arriba);
        ctx.lineTo(marca, fondo);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.textAlign = marca < (izq + der) / 2 ? 'left' : 'right';
        const offset = ctx.textAlign === 'left' ? 5 : -5;
        ctx.fillText('Dardo ' + anterior.valvula_colas_pct + ' → ' + apertura + ' %', marca + offset, arriba + 10);
        break;
      }
    }

    if (esEspuma && consignaVisible) {
      const altura = y(consigna);
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = '#657971';
      ctx.beginPath();
      ctx.moveTo(izq, altura);
      ctx.lineTo(der, altura);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(izq - 3, arriba - 3, der - izq + 6, fondo - arriba + 6);
    ctx.clip();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    muestras.forEach((muestra, i) => {
      if (i === 0) ctx.moveTo(x(muestra.t_sim), y(muestra[variable]));
      else ctx.lineTo(x(muestra.t_sim), y(muestra[variable]));
    });
    ctx.stroke();
    if (esEspuma) {
      const relleno = ctx.createLinearGradient(0, arriba, 0, fondo);
      relleno.addColorStop(0, '#e3a23c33');
      relleno.addColorStop(1, '#e3a23c05');
      ctx.lineTo(x(estado.t_sim), fondo);
      ctx.lineTo(x(muestras[0].t_sim), fondo);
      ctx.closePath();
      ctx.fillStyle = relleno;
      ctx.fill();
      ctx.fillStyle = color;
    }
    ctx.beginPath();
    ctx.arc(x(estado.t_sim), y(estado[variable]), 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function guardarMuestra(muestra) {
  if (muestras.length && muestra.t_sim <= muestras.at(-1).t_sim) muestras = [];
  muestras.push(muestra);
  while (muestras.length > 2 && muestras[1].t_sim < muestra.t_sim - 120) muestras.shift();
  mostrar(muestra);
}

function pausar() {
  ejecutando = false;
  clearTimeout(temporizador);
  cancelAnimationFrame(fotograma);
  actualizarBotones();
}

async function avanzar() {
  if (!ejecutando || ocupado) return;
  ocupado = true;
  actualizarBotones();
  const mandos = {
    dt,
    mv_valvula: Number(el('dardo').value),
    sp_aire: Number(el('aire').value),
    ruido_sensor: el('ruido').checked,
  };
  if (!el('perturbacion').checked) mandos.q_in = Number(el('alimentacion').value);
  try {
    guardarMuestra(await consulta('/step', mandos));
  } catch (error) {
    mostrarError(error);
    pausar();
  } finally {
    ocupado = false;
    actualizarBotones();
    if (ejecutando) {
      siguientePaso = Math.max(siguientePaso + dt * 1000, performance.now());
      temporizador = setTimeout(avanzar, siguientePaso - performance.now());
    }
  }
}

function cargarMandos(muestra) {
  el('alimentacion').value = muestra.q_in;
  el('aire').value = muestra.q_air;
  el('dardo').value = muestra.valvula_colas_pct;
}

async function inicializar() {
  ocupado = true;
  actualizarBotones();
  try {
    muestras = await consulta('/history');
    const actual = muestras.pop();
    cargarMandos(actual);
    guardarMuestra(actual);
  } catch (error) {
    mostrarError(error);
  } finally {
    ocupado = false;
    actualizarBotones();
  }
}

function alternarMarcha() {
  if (ejecutando) {
    pausar();
    return;
  }
  limpiarError();
  ejecutando = true;
  siguientePaso = performance.now();
  fotograma = requestAnimationFrame(animar);
  avanzar();
}

async function restablecer() {
  pausar();
  ocupado = true;
  actualizarBotones();
  try {
    const inicial = await consulta('/reset', {});
    muestras = [];
    cargarMandos(inicial);
    el('consigna').value = 250;
    el('perturbacion').checked = false;
    el('ruido').checked = true;
    limpiarError();
    guardarMuestra(inicial);
  } catch (error) {
    mostrarError(error);
  } finally {
    ocupado = false;
    actualizarBotones();
  }
}

for (const id of Object.keys(control)) {
  el(id).addEventListener('input', () => {
    sincronizarMandos();
    if (id === 'consigna') graficas();
  });
}
el('perturbacion').addEventListener('change', sincronizarMandos);
el('zoom').addEventListener('click', () => {
  const boton = el('zoom');
  boton.setAttribute('aria-pressed', String(boton.getAttribute('aria-pressed') !== 'true'));
  graficas();
});
const observador = new ResizeObserver(() => {
  dibujarCelda(performance.now());
  graficas();
});
observador.observe(el('celda'));
observador.observe(el('graf-pv'));
sincronizarMandos();
if (!el('scada')) {
  el('marcha').addEventListener('click', alternarMarcha);
  el('reiniciar').addEventListener('click', restablecer);
  inicializar();
}

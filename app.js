// App de relevamiento: pantallas. Motor genérico: los formularios y los clientes llegan en el paquete.
import { db, pedirPersistencia } from './db.js';
import * as M from './motor.js';

// ================================================================== utilidades de pantalla

function h(tag, props, ...hijos) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = v;
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of hijos.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

const $app = () => document.getElementById('app');
const hoyISO = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const ahora = () => new Date().toISOString();
const fechaCorta = (iso) => { if (!iso) return ''; const [a, m, d] = iso.slice(0, 10).split('-'); return `${d}/${m}/${a.slice(2)}`; };
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'v-' + Date.now() + '-' + Math.random().toString(16).slice(2));

function aviso(texto, tipo = 'ok') {
  const t = h('div', { class: 'toast ' + tipo }, texto);
  document.body.append(t);
  setTimeout(() => t.remove(), 3500);
}

function confirmar(texto) { return window.confirm(texto); }

function boton(texto, onclick, clase = '', extra = {}) {
  return h('button', { class: 'btn ' + clase, onclick, type: 'button', ...extra }, texto);
}

// ================================================================== estado

const E = { paquetes: [], visitas: [], visita: null, paquete: null, irA: null };
let _tGuardar = null;

async function cargarTodo() {
  E.paquetes = await db.todos('paquetes');
  E.visitas = await db.todos('visitas');
}

function guardarVisita(inmediato = false) {
  const v = E.visita;
  if (!v) return;
  v.actualizado = ahora();
  clearTimeout(_tGuardar);
  const hacer = () => db.guardar('visitas', v).catch(e => aviso('No se pudo guardar: ' + e, 'error'));
  if (inmediato) return hacer();
  _tGuardar = setTimeout(hacer, 250);
}

const soloLectura = () => E.visita && E.visita.estado !== 'en_curso';
const form = () => E.paquete.formularios.find(f => f.formulario === E.visita.formulario);

// ================================================================== navegación

function ir(ruta) { location.hash = ruta; }

async function enrutar() {
  const partes = (location.hash.replace(/^#\/?/, '') || '').split('/').filter(Boolean);
  window.scrollTo(0, 0);
  if (partes[0] !== 'v') { E.visita = null; return pantallaInicio(); }
  const v = E.visitas.find(x => x.visita_id === partes[1]) || await db.obtener('visitas', partes[1]);
  if (!v) return ir('/');
  E.visita = v;
  E.paquete = E.paquetes.find(p => p.paquete_id === v.paquete_id);
  if (!E.paquete) { aviso('Falta el paquete de esta visita', 'error'); return ir('/'); }
  const sub = partes[2];
  if (!sub) return pantallaVisita();
  if (sub === 's') return pantallaSeccion(decodeURIComponent(partes[3]));
  if (sub === 'obs') return pantallaExplicativo();
  if (sub === 'seg') return pantallaSeguimientos();
  if (sub === 'cond') return pantallaCondiciones();
  if (sub === 'rev') return pantallaRevision();
  return pantallaVisita();
}

function barra(titulo, atras, derecha) {
  return h('header', { class: 'barra' },
    atras ? boton('←', () => ir(atras), 'atras', { 'aria-label': 'Volver' }) : h('span', { class: 'logo' }, '🔥'),
    h('div', { class: 'barra-titulo' }, titulo),
    derecha || boton('◐', alternarTema, 'icono', { 'aria-label': 'Cambiar tema' }));
}

function montar(...nodos) {
  const a = $app();
  a.replaceChildren(...nodos);
}

// ================================================================== tema

function aplicarTema() {
  let t = null; try { t = localStorage.getItem('tema'); } catch (e) {}
  if (t) document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme;
}
function alternarTema() {
  const oscuro = document.documentElement.dataset.theme
    ? document.documentElement.dataset.theme === 'dark'
    : matchMedia('(prefers-color-scheme: dark)').matches;
  try { localStorage.setItem('tema', oscuro ? 'light' : 'dark'); } catch (e) {}
  aplicarTema();
}

// ================================================================== INICIO

function ultimosPaquetes() {
  const por = {};
  for (const p of E.paquetes) {
    const c = p.cliente.id;
    if (!por[c] || p.generado > por[c].generado) por[c] = p;
  }
  return Object.values(por).sort((a, b) => a.cliente.nombre.localeCompare(b.cliente.nombre));
}

function porcentaje(v) {
  const p = E.paquetes.find(x => x.paquete_id === v.paquete_id);
  if (!p) return 0;
  const f = p.formularios.find(x => x.formulario === v.formulario);
  const req = M.clavesRequeridas(f, v.respuestas);
  return req.length ? Math.round(100 * req.filter(r => M.respondida(v.respuestas[r.clave])).length / req.length) : 100;
}

function pantallaInicio() {
  const entrada = h('input', { type: 'file', accept: '.json,application/json', multiple: true, class: 'oculto', onchange: importarPaquetes });
  const enCurso = E.visitas.filter(v => v.estado === 'en_curso').sort((a, b) => b.actualizado.localeCompare(a.actualizado));
  const cerradas = E.visitas.filter(v => v.estado !== 'en_curso').sort((a, b) => b.actualizado.localeCompare(a.actualizado)).slice(0, 15);
  const nombreCli = (v) => (E.paquetes.find(p => p.paquete_id === v.paquete_id) || { cliente: { nombre: v.cliente_id } }).cliente.nombre;

  montar(
    barra('Relevamiento'),
    h('main', { class: 'contenido' },
      h('div', { class: 'fila-botones' },
        boton('📥 Importar paquete', () => entrada.click(), 'primario grande'),
        entrada),

      h('h2', {}, 'Visitas en curso'),
      enCurso.length ? enCurso.map(v => h('button', { class: 'tarjeta', type: 'button', onclick: () => ir('/v/' + v.visita_id) },
        h('div', { class: 'tarjeta-titulo' }, `${nombreCli(v)} · ${v.formulario}`),
        h('div', { class: 'tarjeta-sub' }, `${fechaCorta(v.fecha)} · ${v.tecnico || 'sin técnico'} · ${porcentaje(v)} % completo`),
        h('div', { class: 'progreso' }, h('div', { style: `width:${porcentaje(v)}%` }))))
        : h('p', { class: 'vacio' }, 'No hay visitas en curso.'),

      h('h2', {}, 'Empezar una visita'),
      ultimosPaquetes().length ? ultimosPaquetes().map(p => {
        const dias = Math.floor((Date.now() - new Date(p.generado)) / 864e5);
        return h('div', { class: 'tarjeta estatica' },
          h('div', { class: 'tarjeta-titulo' }, p.cliente.nombre),
          h('div', { class: 'tarjeta-sub' + (dias > 30 ? ' alerta-txt' : '') },
            `Paquete del ${fechaCorta(p.generado)}${dias > 30 ? ` — tiene ${dias} días: conviene pedir uno nuevo` : ''}`),
          h('div', { class: 'fila-botones' }, p.formularios.map(f => boton('▶ ' + f.formulario, () => nuevaVisita(p, f.formulario), 'secundario'))));
      }) : h('p', { class: 'vacio' }, 'Todavía no hay paquetes. Tocá "Importar paquete" y elegí el archivo en Drive (carpeta Relevamiento › 1 Paquetes).'),

      h('h2', {}, 'Cerradas'),
      cerradas.length ? cerradas.map(v => h('div', { class: 'tarjeta estatica' },
        h('div', { class: 'tarjeta-titulo' }, `${nombreCli(v)} · ${v.formulario} · r${v.revision}`),
        h('div', { class: 'tarjeta-sub' }, `${fechaCorta(v.fecha)} · ${v.exportada ? '✔ exportada ' + fechaCorta(v.exportada) : '⚠ falta exportar'}`),
        h('div', { class: 'fila-botones' },
          boton('Abrir', () => ir('/v/' + v.visita_id), 'secundario'),
          boton('📤 Exportar', () => exportarVisita(v), v.exportada ? 'secundario' : 'primario'))))
        : h('p', { class: 'vacio' }, 'Ninguna.'),

      h('h2', {}, 'Datos'),
      h('div', { class: 'fila-botones' },
        boton('💾 Respaldo de todas las visitas', exportarRespaldo, 'secundario'),
        boton('🗑 Borrar paquetes viejos', borrarPaquetesViejos, 'secundario')),
      h('p', { class: 'pie' }, `Versión ${M.APP_VERSION} · los datos quedan solo en esta tablet hasta que exportás.`)
    ));
}

async function importarPaquetes(ev) {
  const archivos = [...ev.target.files];
  let n = 0;
  for (const a of archivos) {
    try {
      const p = JSON.parse(await a.text());
      if (p.tipo !== 'paquete') throw new Error('no es un paquete de visita');
      if (p.schema_version > M.SCHEMA_VERSION) throw new Error('el paquete es de una versión más nueva: actualizá la app');
      await db.guardar('paquetes', p);
      n++;
    } catch (e) {
      aviso(`${a.name}: ${e.message}`, 'error');
    }
  }
  await cargarTodo();
  if (n) aviso(`${n} paquete(s) importado(s)`);
  pantallaInicio();
}

async function borrarPaquetesViejos() {
  const usados = new Set(E.visitas.filter(v => v.estado === 'en_curso' || !v.exportada).map(v => v.paquete_id));
  const ultimos = new Set(ultimosPaquetes().map(p => p.paquete_id));
  const borrar = E.paquetes.filter(p => !usados.has(p.paquete_id) && !ultimos.has(p.paquete_id));
  if (!borrar.length) return aviso('No hay paquetes viejos para borrar');
  if (!confirmar(`Se borran ${borrar.length} paquete(s) reemplazados por otros más nuevos. ¿Seguir?`)) return;
  for (const p of borrar) await db.borrar('paquetes', p.paquete_id);
  await cargarTodo(); pantallaInicio();
}

async function nuevaVisita(paquete, formulario) {
  const abierta = E.visitas.find(v => v.estado === 'en_curso' && v.paquete_id === paquete.paquete_id && v.formulario === formulario);
  if (abierta && !confirmar(`Ya hay una visita en curso de ${paquete.cliente.nombre} ${formulario}. ¿Empezar otra igual?`)) return ir('/v/' + abierta.visita_id);
  let tecnico = '';
  try { tecnico = localStorage.getItem('ultimo_tecnico') || ''; } catch (e) {}
  if (!tecnico && paquete.cliente.tecnicos.length === 1) tecnico = paquete.cliente.tecnicos[0];
  const v = {
    visita_id: uuid(), revision: 1, paquete_id: paquete.paquete_id, cliente_id: paquete.cliente.id,
    formulario, estado: 'en_curso', tecnico, fecha: hoyISO(), inicio: ahora(), cierre: null, actualizado: ahora(),
    respuestas: {}, explicativo: [], condiciones: [], condiciones_armadas: false, seg_cambios: {}, seg_nuevos: [], exportada: null,
  };
  await db.guardar('visitas', v);
  E.visitas.push(v);
  ir('/v/' + v.visita_id);
}

// ================================================================== VISITA (índice)

function pantallaVisita() {
  const v = E.visita, p = E.paquete, f = form();
  const ro = soloLectura();
  const tecnicos = [...new Set([...(p.cliente.tecnicos || []), ...(v.tecnico ? [v.tecnico] : [])])];
  const otro = h('input', { type: 'text', class: 'campo', placeholder: 'Otro técnico', value: tecnicos.includes(v.tecnico) ? '' : v.tecnico, disabled: ro,
    onchange: (e) => { if (e.target.value.trim()) { v.tecnico = e.target.value.trim(); guardarVisita(); pantallaVisita(); } } });

  const pend = M.pendientes(v, p);
  const nSeg = Object.values(v.seg_cambios).filter(c => Object.keys(c).length).length + v.seg_nuevos.length;

  montar(
    barra(`${p.cliente.nombre} · ${f.formulario}`, '/'),
    h('main', { class: 'contenido' },
      ro ? bannerCerrada() : null,
      h('section', { class: 'bloque' },
        h('div', { class: 'etiqueta' }, f.titulo),
        h('div', { class: 'tarjeta-sub' }, `Referencia ${f.referencia} · Cliente ${p.cliente.nombre}`),
        h('label', { class: 'etiqueta' }, 'Técnico a cargo de las pruebas'),
        h('div', { class: 'fila-botones' }, tecnicos.map(t => boton(t, () => {
          v.tecnico = t; try { localStorage.setItem('ultimo_tecnico', t); } catch (e) {} guardarVisita(); pantallaVisita();
        }, v.tecnico === t ? 'elegido' : 'secundario', { disabled: ro }))),
        otro,
        h('label', { class: 'etiqueta' }, 'Fecha'),
        h('input', { type: 'date', class: 'campo', value: v.fecha, disabled: ro, onchange: (e) => { v.fecha = e.target.value; guardarVisita(); } })),

      h('h2', {}, 'Planilla'),
      f.secciones.map(s => {
        const pr = M.progresoSeccion(s, v.respuestas);
        const cls = pr.hechas === pr.total ? 'completa' : pr.hechas ? 'en-curso' : '';
        return h('button', { class: 'seccion-link ' + cls, type: 'button', onclick: () => ir(`/v/${v.visita_id}/s/${encodeURIComponent(s.id)}`) },
          h('span', {}, s.titulo), h('span', { class: 'contador' }, `${pr.hechas}/${pr.total}`));
      }),

      h('h2', {}, 'Observaciones y seguimientos'),
      h('button', { class: 'seccion-link', type: 'button', onclick: () => ir(`/v/${v.visita_id}/obs`) },
        h('span', {}, f.explicativo.titulo), h('span', { class: 'contador' }, String(v.explicativo.length))),
      h('button', { class: 'seccion-link', type: 'button', onclick: () => ir(`/v/${v.visita_id}/seg`) },
        h('span', {}, 'Seguimientos'), h('span', { class: 'contador' }, nSeg ? `${nSeg} cambios` : `${p.seguimientos.filas.length} ítems`)),
      h('button', { class: 'seccion-link', type: 'button', onclick: () => ir(`/v/${v.visita_id}/cond`) },
        h('span', {}, 'Condiciones relevantes (lo lee el cliente)'), h('span', { class: 'contador' }, `${v.condiciones.length}/${M.maxCondiciones(p)}`)),

      h('h2', {}, 'Cierre'),
      h('button', { class: 'seccion-link ' + (pend.faltan.length || pend.alertas.length ? 'pendiente' : 'completa'), type: 'button', onclick: () => ir(`/v/${v.visita_id}/rev`) },
        h('span', {}, 'Revisión y cierre'),
        h('span', { class: 'contador' }, pend.faltan.length || pend.alertas.length ? `faltan ${pend.faltan.length + pend.alertas.length}` : 'listo')),
      ro ? null : h('div', { class: 'fila-botones separado' }, boton('🗑 Descartar visita', descartarVisita, 'peligro'))
    ));
}

function bannerCerrada() {
  const v = E.visita;
  return h('div', { class: 'banner' },
    h('div', {}, `Visita cerrada (revisión ${v.revision}). ${v.exportada ? 'Exportada el ' + fechaCorta(v.exportada) + '.' : 'Falta exportarla.'}`),
    h('div', { class: 'fila-botones' },
      boton('📤 Exportar a Drive', () => exportarVisita(v), 'primario'),
      boton('↺ Reabrir', reabrirVisita, 'secundario')));
}

async function descartarVisita() {
  if (!confirmar('¿Descartar esta visita? Se pierde todo lo cargado.')) return;
  await db.borrar('visitas', E.visita.visita_id);
  await cargarTodo(); ir('/');
}

async function reabrirVisita() {
  if (!confirmar('Se reabre la visita como revisión nueva. Después de corregir hay que volver a cerrarla y exportarla. ¿Seguir?')) return;
  const v = E.visita;
  v.estado = 'en_curso'; v.revision += 1; v.cierre = null; v.exportada = null;
  await guardarVisita(true);
  enrutar();
}

// ================================================================== SECCIÓN

function pantallaSeccion(secId) {
  const v = E.visita, f = form();
  const idx = f.secciones.findIndex(s => s.id === secId);
  const s = f.secciones[idx];
  if (!s) return ir('/v/' + v.visita_id);
  const sig = f.secciones[idx + 1];
  const contador = h('span', { class: 'contador-barra' });
  const actualizarContador = () => { const pr = M.progresoSeccion(s, v.respuestas); contador.textContent = `${pr.hechas}/${pr.total}`; };
  actualizarContador();

  let cuerpo;
  if (s.layout === 'por_equipo') {
    cuerpo = s.equipos.map(eq => h('section', { class: 'bloque' },
      h('h3', {}, eq.titulo),
      s.items.filter(it => it.equipo === eq.id).map(it => tarjetaItem(s, it, actualizarContador))));
  } else if (s.layout === 'dos_controles') {
    cuerpo = [h('div', { class: 'dos-encabezado' }, h('span', {}, s.unidad_titulo || ''), h('span', {}, 'Primer Control'), h('span', {}, 'Segundo Control')),
      s.items.map(it => tarjetaItem(s, it, actualizarContador))];
  } else {
    let grupo = null;
    cuerpo = s.items.map(it => {
      const out = [];
      if (it.grupo && it.grupo !== grupo) { grupo = it.grupo; out.push(h('h3', {}, grupo)); }
      out.push(tarjetaItem(s, it, actualizarContador));
      return out;
    });
  }

  montar(
    barra(s.titulo, '/v/' + v.visita_id, contador),
    h('main', { class: 'contenido' },
      soloLectura() ? bannerCerrada() : null,
      cuerpo,
      h('div', { class: 'fila-botones separado' },
        sig ? boton(`Siguiente: ${sig.titulo} →`, () => ir(`/v/${v.visita_id}/s/${encodeURIComponent(sig.id)}`), 'primario grande')
            : boton('Ir a observaciones →', () => ir(`/v/${v.visita_id}/obs`), 'primario grande'))));

  if (E.irA) {
    const el = document.querySelector(`[data-clave="${CSS.escape(E.irA)}"]`) || document.querySelector(`[data-item="${CSS.escape(E.irA.split('@')[0])}"]`);
    E.irA = null;
    if (el) { el.scrollIntoView({ block: 'center' }); el.classList.add('resaltar'); }
  }
}

function setRespuesta(clave, r) {
  const v = E.visita;
  if (r === null) delete v.respuestas[clave]; else v.respuestas[clave] = r;
  guardarVisita();
}

// Tarjeta de un ítem. Se vuelve a dibujar sola cuando cambia la respuesta.
function tarjetaItem(s, it, alCambiar) {
  const v = E.visita;
  if (it.tipo === 'instruccion') return h('div', { class: 'instruccion' }, it.texto);
  const visible = M.itemVisible(it, v.respuestas);
  if (!visible) return h('div', { class: 'item oculto-cond', 'data-item': it.id }, h('span', { class: 'ref' }, it.ref || ''), it.texto, h('span', { class: 'chip' }, 'N/A (no corresponde)'));

  const claves = M.clavesItem(s, it);
  let tarjeta;
  const redibujar = () => {
    const activo = document.activeElement;
    const k = activo && tarjeta.contains(activo) ? activo.dataset.k : null;
    const nueva = tarjetaItem(s, it, alCambiar);
    tarjeta.replaceWith(nueva);
    tarjeta = nueva;
    if (k) { const e2 = nueva.querySelector(`[data-k="${CSS.escape(k)}"]`); if (e2) e2.focus(); }
    alCambiar && alCambiar();
    // ítems que dependen de este (mostrar_si)
    const f = form();
    for (const sec of f.secciones) for (const otro of sec.items) {
      if (otro.mostrar_si && it.id in otro.mostrar_si) {
        const viejo = document.querySelector(`[data-item="${CSS.escape(otro.id)}"]`);
        if (viejo) viejo.replaceWith(tarjetaItem(sec, otro, alCambiar));
      }
    }
  };
  const cambiar = (clave, r, avanzar) => {
    setRespuesta(clave, r);
    setTimeout(() => {
      redibujar();
      if (avanzar) siguientePendiente(tarjeta);
    }, 0);
  };

  const completos = claves.every(k => M.respondida(v.respuestas[k]));
  const raro = claves.some(k => M.fueraDeLoNormal(it, v.respuestas[k]));
  const alertas = claves.map(k => [k, M.alerta(it, k, v.respuestas[k], E.paquete)]).filter(([, a]) => a);
  const refTxt = Array.isArray(it.ref) ? it.ref.join(' / ') : (it.ref || '');

  const controles = claves.map((k, i) => h('div', { class: 'control' + (claves.length > 1 ? ' doble' : '') },
    claves.length > 1 ? h('span', { class: 'ctl-etq' }, i === 0 ? '1er' : '2do') : null,
    control(it, k, v.respuestas[k], cambiar)));

  const refsPrev = claves.map(k => M.referencia(E.paquete, k)).filter(Boolean);
  const prev = refsPrev.length && it.tipo === 'numero'
    ? h('div', { class: 'previo' }, 'Anterior: ' + [...new Set(refsPrev.map(r => `${r.valor} ${it.unidad || ''}`.trim()))].join(' / ') + ` (${refsPrev[0].fecha})`)
    : null;

  tarjeta = h('div', { class: `item ${completos ? 'hecho' : ''} ${raro ? 'raro' : ''} ${alertas.length ? 'con-alerta' : ''}`, 'data-item': it.id, 'data-clave': claves[0] },
    h('div', { class: 'item-texto' }, refTxt ? h('span', { class: 'ref' }, refTxt) : null, it.texto,
      it.extra ? h('span', { class: 'chip' }, 'no está en el PDF') : null,
      it.unidad && it.tipo === 'numero' ? h('span', { class: 'unidad' }, it.unidad) : null),
    h('div', { class: 'controles' }, controles),
    prev,
    alertas.map(([k, a]) => h('div', { class: 'alerta' },
      `⚠ Diferencia de ${a.pct} % con el anterior (${a.ref.valor}). ¿Está bien?`,
      v.respuestas[k].confirmado ? h('span', { class: 'chip ok' }, '✔ confirmado')
        : boton('Sí, está bien', () => { v.respuestas[k].confirmado = true; guardarVisita(); redibujar(); }, 'secundario chico', { disabled: soloLectura() }))),
    raro ? h('div', { class: 'raro-txt' }, 'Respuesta fuera de lo normal. ',
      boton('+ Observación', () => nuevaObservacion(it.equipo || 'EG', ''), 'secundario chico', { disabled: soloLectura() })) : null,
    claves.map(k => v.respuestas[k] && v.respuestas[k].coment ? h('div', { class: 'comentario' }, '💬 ' + v.respuestas[k].coment) : null));
  return tarjeta;
}

function siguientePendiente(desde) {
  let el = desde.nextElementSibling;
  while (el && !(el.classList.contains('item') && !el.classList.contains('hecho') && !el.classList.contains('oculto-cond'))) el = el.nextElementSibling;
  if (el) {
    const r = el.getBoundingClientRect();
    if (r.bottom > window.innerHeight - 20 || r.top < 60) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
}

// Control según el tipo de respuesta + menú de salida explícita.
function control(it, k, r, cambiar) {
  const ro = soloLectura();
  const menu = () => menuSalida(it, k, r, cambiar);
  if (r && r.estado) {
    return h('div', { class: 'fila-ctl' },
      h('span', { class: 'chip salida' }, M.SALIDAS[r.estado]),
      boton('⋯', menu, 'icono', { disabled: ro, 'aria-label': 'Más opciones' }));
  }
  const btnSel = (val, txt, cls = '') => boton(txt, () => cambiar(k, { ...(r || {}), v: val, confirmado: undefined }, true),
    `opcion ${cls} ${r && r.v === val ? 'elegido' : ''}`, { disabled: ro, 'data-k': k + ':' + val });

  let cuerpo;
  switch (it.tipo) {
    case 'si_no':
      cuerpo = [btnSel('si', 'SI', 'si'), btnSel('no', 'NO', 'no')]; break;
    case 'si_no_na':
      cuerpo = [btnSel('si', 'SI', 'si'), btnSel('no', 'NO', 'no'),
        boton('N/A', () => cambiar(k, { estado: 'na', coment: r && r.coment }, true), 'opcion na', { disabled: ro })]; break;
    case 'opcion':
      cuerpo = it.opciones.map(o => btnSel(o, o)); break;
    case 'numero': {
      const inp = h('input', { type: 'text', inputmode: it.entero ? 'numeric' : 'decimal', class: 'num', 'data-k': k, disabled: ro,
        value: r && typeof r.v === 'number' ? String(r.v).replace('.', ',') : (r && r.borrador) || '', placeholder: it.unidad || '',
        oninput: (e) => { E.visita.respuestas[k] = { ...(E.visita.respuestas[k] || {}), borrador: e.target.value }; guardarVisita(); },
        onchange: (e) => {
          const t = e.target.value.trim().replace(',', '.');
          if (t === '') return cambiar(k, null);
          const n = Number(t);
          if (!isFinite(n) || (it.entero && !Number.isInteger(n))) { aviso(it.entero ? 'Tiene que ser un número entero' : 'No es un número válido', 'error'); e.target.value = ''; return cambiar(k, null); }
          cambiar(k, { v: n, coment: r && r.coment });
        },
        onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); } });
      cuerpo = [inp]; break;
    }
    case 'duracion': {
      const [hh, mm] = r && r.txt ? r.txt.split(':') : ['', ''];
      const leer = (card) => {
        const a = card.querySelector('[data-k="' + CSS.escape(k + ':h') + '"]').value.trim();
        const b = card.querySelector('[data-k="' + CSS.escape(k + ':m') + '"]').value.trim();
        if (a === '' && b === '') return cambiar(k, null);
        const H = Number(a || 0), Mi = Number(b || 0);
        if (!Number.isInteger(H) || !Number.isInteger(Mi) || Mi >= 60 || H < 0 || Mi < 0) { aviso('Horas enteras y minutos de 0 a 59', 'error'); return; }
        cambiar(k, { v: H * 60 + Mi, txt: `${H}:${String(Mi).padStart(2, '0')}`, coment: r && r.coment });
      };
      const cont = h('div', { class: 'duracion' });
      cont.append(
        h('input', { type: 'text', inputmode: 'numeric', class: 'num corto', 'data-k': k + ':h', value: hh, disabled: ro, placeholder: 'h', onchange: () => leer(cont) }),
        h('span', {}, 'h'),
        h('input', { type: 'text', inputmode: 'numeric', class: 'num corto', 'data-k': k + ':m', value: mm, disabled: ro, placeholder: 'min', onchange: () => leer(cont) }),
        h('span', {}, 'min'));
      cuerpo = [cont]; break;
    }
    case 'fecha':
      cuerpo = [h('input', { type: 'date', class: 'campo fecha', 'data-k': k, value: r && r.v || '', disabled: ro, max: hoyISO(),
        onchange: (e) => cambiar(k, e.target.value ? { v: e.target.value, coment: r && r.coment } : null) }),
        boton('Hoy', () => cambiar(k, { v: E.visita.fecha || hoyISO(), coment: r && r.coment }, true), 'secundario chico', { disabled: ro })];
      break;
    case 'texto':
      cuerpo = [h('textarea', { class: 'campo', 'data-k': k, disabled: ro, rows: 2, onchange: (e) => cambiar(k, e.target.value.trim() ? { v: e.target.value.trim() } : null) }, r && r.v || '')];
      break;
    default:
      cuerpo = [`Tipo desconocido: ${it.tipo}`];
  }
  return h('div', { class: 'fila-ctl' }, cuerpo, boton('⋯', menu, 'icono', { disabled: ro, 'aria-label': 'Más opciones' }));
}

function menuSalida(it, k, r, cambiar) {
  const fondo = h('div', { class: 'modal-fondo', onclick: (e) => { if (e.target === fondo) fondo.remove(); } });
  const coment = h('textarea', { class: 'campo', rows: 3, placeholder: 'Comentario (opcional)' }, (r && r.coment) || '');
  const elegir = (estado) => { fondo.remove(); cambiar(k, { estado, coment: coment.value.trim() || undefined }, true); };
  fondo.append(h('div', { class: 'modal' },
    h('h3', {}, it.texto + (k.includes('@') ? (k.endsWith('@1') ? ' · 1er control' : ' · 2do control') : '')),
    h('p', { class: 'tarjeta-sub' }, 'Si no se puede responder, elegí por qué. Así no queda en blanco.'),
    h('div', { class: 'fila-botones' },
      boton('N/A', () => elegir('na'), 'opcion grande'),
      boton('s/d (sin dato)', () => elegir('sd'), 'opcion grande'),
      boton('No se pudo', () => elegir('no_se_pudo'), 'opcion grande')),
    coment,
    h('div', { class: 'fila-botones' },
      boton('Guardar comentario', () => {
        fondo.remove();
        const c = coment.value.trim() || undefined;
        if (r) cambiar(k, { ...r, coment: c }); else if (c) aviso('Primero respondé el campo', 'error');
      }, 'primario'),
      r ? boton('Borrar respuesta', () => { fondo.remove(); cambiar(k, null); }, 'peligro') : null,
      boton('Cancelar', () => fondo.remove(), 'secundario'))));
  document.body.append(fondo);
}

// ================================================================== EXPLICATIVO

function nuevaObservacion(ref, texto) {
  const v = E.visita;
  const id = 'o' + (Math.max(0, ...v.explicativo.map(o => Number(o.id.slice(1)) || 0)) + 1);
  v.explicativo.push({ id, ref, texto, condicion: false, seguimiento: null, existente: null });
  guardarVisita();
  E.irA = id;
  const ya = location.hash.endsWith('/obs');
  ir(`/v/${v.visita_id}/obs`);
  if (ya) pantallaExplicativo();
}

function pantallaExplicativo() {
  const v = E.visita, f = form(), ro = soloLectura();
  montar(
    barra(f.explicativo.titulo, '/v/' + v.visita_id),
    h('main', { class: 'contenido' },
      ro ? bannerCerrada() : null,
      h('p', { class: 'ayuda' }, 'Cada observación lleva una referencia (equipo) y el texto. Desde acá se crea el seguimiento o se vincula a uno que ya existe, y se marca si va a Condiciones relevantes (lo lee el cliente).'),
      v.explicativo.length ? v.explicativo.map(o => tarjetaObs(o)) : h('p', { class: 'vacio' }, 'Sin observaciones.'),
      ro ? null : boton('+ Agregar observación', () => nuevaObservacion('EG', ''), 'primario grande'),
      h('div', { class: 'fila-botones separado' },
        boton('Seguimientos →', () => ir(`/v/${v.visita_id}/seg`), 'secundario grande'))));
  if (E.irA) {
    const el = document.querySelector(`[data-obs="${E.irA}"]`); E.irA = null;
    if (el) { el.scrollIntoView({ block: 'center' }); const t = el.querySelector('textarea'); if (t) t.focus(); }
  }
}

function tarjetaObs(o) {
  const v = E.visita, p = E.paquete, f = form(), ro = soloLectura();
  const nuevo = o.seguimiento ? v.seg_nuevos.find(n => n.id === o.seguimiento) : null;
  const exist = o.existente ? p.seguimientos.filas.find(x => M.claveSeg(x) === o.existente) : null;
  const redibujar = () => { const n = tarjetaObs(o); card.replaceWith(n); };
  const parec = !nuevo && !exist && o.texto.trim() ? M.parecidos(o.texto, p.seguimientos.filas) : [];
  const anexo = nuevo ? nuevo['A Anexo'] : exist ? M.segEfectivo(exist, v)['A Anexo'] : null;

  const card = h('div', { class: 'item obs', 'data-obs': o.id },
    h('div', { class: 'fila-botones' }, f.explicativo.refs.map(r => boton(r, () => { o.ref = r; guardarVisita(); redibujar(); }, 'chico ' + (o.ref === r ? 'elegido' : 'secundario'), { disabled: ro }))),
    h('textarea', { class: 'campo', rows: 3, placeholder: 'Qué se observó', disabled: ro,
      oninput: (e) => { o.texto = e.target.value; if (nuevo) nuevo['Ítem'] = o.texto; guardarVisita(); },
      onchange: () => redibujar() }, o.texto),
    h('label', { class: 'check' },
      h('input', { type: 'checkbox', checked: o.condicion, disabled: ro || anexo === 'No', onchange: (e) => { o.condicion = e.target.checked; v.condiciones_armadas = false; guardarVisita(); } }),
      anexo === 'No' ? ' Interno (A Anexo = No): no puede ir a Condiciones relevantes' : ' Va a Condiciones relevantes (lo lee el cliente)'),
    nuevo ? h('div', { class: 'vinculo' }, `🆕 Seguimiento nuevo · ${nuevo.Sistema} · ${nuevo.Elemento} · ${nuevo.Tipo} · Vigente ${nuevo.Vigente} · A Anexo ${nuevo['A Anexo']}`,
      h('div', { class: 'fila-botones' },
        boton('Editar seguimiento', () => { E.irA = nuevo.id; ir(`/v/${v.visita_id}/seg`); }, 'secundario chico'),
        boton('Quitar seguimiento', () => { v.seg_nuevos = v.seg_nuevos.filter(n => n !== nuevo); o.seguimiento = null; guardarVisita(); redibujar(); }, 'secundario chico', { disabled: ro })))
      : null,
    exist ? h('div', { class: 'vinculo' }, `🔗 Es el seguimiento existente (fila ${exist.fila}, ${exist.Fecha}): "${exist['Ítem'].slice(0, 120)}" — queda marcado como verificado hoy.`,
      boton('Desvincular', () => { o.existente = null; guardarVisita(); redibujar(); }, 'secundario chico', { disabled: ro }))
      : null,
    !nuevo && !exist && !ro ? h('div', { class: 'vinculo' },
      parec.length ? [h('div', { class: 'etiqueta' }, '¿Ya existe? Seguimientos parecidos:'),
        parec.map(x => h('div', { class: 'parecido' },
          h('div', {}, `${x.fila.Fecha} · ${x.fila.Elemento} · Vigente ${x.fila.Vigente}: ${x.fila['Ítem']}`),
          boton('Es este', () => {
            o.existente = M.claveSeg(x.fila);
            const c = v.seg_cambios[o.existente] = v.seg_cambios[o.existente] || {};
            c.verificado_hoy = true;
            guardarVisita(); redibujar();
          }, 'secundario chico')))] : null,
      h('div', { class: 'fila-botones' },
        boton('Crear seguimiento nuevo', () => {
          const id = 'nuevo-' + (Math.max(0, ...v.seg_nuevos.map(n => Number(n.id.split('-')[1]) || 0)) + 1);
          v.seg_nuevos.push({ id, Sistema: ['ECA', 'BIE'].includes(o.ref) ? 'Montante' : 'Maquina', Elemento: M.elementoPorRef(o.ref),
            'Ítem': o.texto, Tipo: 'Anotación', Vigente: 'Si', 'A Anexo': 'Si' });
          o.seguimiento = id; guardarVisita(); redibujar();
        }, 'secundario', { disabled: !o.texto.trim() })),
      h('p', { class: 'ayuda' }, 'Si no creás ni vinculás un seguimiento, la observación queda solo en el informe de importación.'))
      : null,
    ro ? null : boton('🗑 Borrar observación', () => {
      if (!confirmar('¿Borrar esta observación?')) return;
      v.explicativo = v.explicativo.filter(x => x !== o);
      if (nuevo) v.seg_nuevos = v.seg_nuevos.filter(n => n !== nuevo);
      v.condiciones = v.condiciones.filter(c => c.origen !== 'obs:' + o.id);
      guardarVisita(); pantallaExplicativo();
    }, 'peligro chico'));
  return card;
}

// ================================================================== SEGUIMIENTOS

let filtroSeg = 'vigentes', buscarSeg = '';

function pantallaSeguimientos() {
  const v = E.visita, p = E.paquete, ro = soloLectura();
  const filtros = { vigentes: 'Vigentes', no_vigentes: 'No vigentes', anexo: 'A Anexo', internos: 'Internos', cambiados: 'Cambiados hoy', todos: 'Todos' };
  const filas = p.seguimientos.filas.map(f => M.segEfectivo(f, v)).filter(e => {
    if (buscarSeg && !M.normalizar(e['Ítem'] + ' ' + e.Elemento).includes(M.normalizar(buscarSeg))) return false;
    return { vigentes: e.Vigente === 'Si', no_vigentes: e.Vigente !== 'Si', anexo: e['A Anexo'] === 'Si', internos: e['A Anexo'] !== 'Si', cambiados: e.cambiado, todos: true }[filtroSeg];
  });
  const lista = h('div', {});
  const dibujarLista = () => lista.replaceChildren(...(filas.length ? filas.map(e => tarjetaSeg(e)) : [h('p', { class: 'vacio' }, 'Nada con este filtro.')]));
  dibujarLista();

  montar(
    barra('Seguimientos', '/v/' + v.visita_id),
    h('main', { class: 'contenido' },
      ro ? bannerCerrada() : null,
      h('h2', {}, `Nuevos de hoy (${v.seg_nuevos.length})`),
      v.seg_nuevos.map(n => tarjetaNuevo(n)),
      ro ? null : boton('+ Nuevo ítem de seguimiento', () => {
        const id = 'nuevo-' + (Math.max(0, ...v.seg_nuevos.map(n => Number(n.id.split('-')[1]) || 0)) + 1);
        v.seg_nuevos.push({ id, Sistema: 'Maquina', Elemento: '', 'Ítem': '', Tipo: 'Anotación', Vigente: 'Si', 'A Anexo': 'Si' });
        E.irA = id; guardarVisita(); pantallaSeguimientos();
      }, 'primario grande'),
      h('h2', {}, `Hoja "${p.seguimientos.hoja}" (${p.seguimientos.filas.length})`),
      h('div', { class: 'fila-botones filtros' }, Object.entries(filtros).map(([k, t]) =>
        boton(t, () => { filtroSeg = k; pantallaSeguimientos(); }, 'chico ' + (filtroSeg === k ? 'elegido' : 'secundario')))),
      h('input', { type: 'search', class: 'campo', placeholder: 'Buscar…', value: buscarSeg,
        onchange: (e) => { buscarSeg = e.target.value; pantallaSeguimientos(); } }),
      h('p', { class: 'ayuda' }, 'Si no tocás "Verificado hoy", se conserva la fecha anterior. Al importar, los vigentes no verificados quedan pintados de amarillo.'),
      lista));
  if (E.irA) {
    const el = document.querySelector(`[data-nuevo="${E.irA}"]`); E.irA = null;
    if (el) { el.scrollIntoView({ block: 'center' }); }
  }
}

function siNo(valor, alElegir, ro) {
  return [boton('Si', () => alElegir('Si'), 'opcion chico ' + (valor === 'Si' ? 'elegido si' : '')), boton('No', () => alElegir('No'), 'opcion chico ' + (valor === 'No' ? 'elegido no' : ''))]
    .map(b => { b.disabled = ro; return b; });
}

function tarjetaSeg(e) {
  const v = E.visita, ro = soloLectura();
  const k = M.claveSeg(e);
  const orig = E.paquete.seguimientos.filas.find(f => M.claveSeg(f) === k);
  let card;
  const set = (campo, val) => {
    const c = v.seg_cambios[k] = v.seg_cambios[k] || {};
    if (campo === 'verificado_hoy') { if (val) c.verificado_hoy = true; else delete c.verificado_hoy; }
    else if (orig[campo] === val) delete c[campo]; else c[campo] = val;
    if (!Object.keys(c).length) delete v.seg_cambios[k];
    v.condiciones_armadas = false;
    guardarVisita();
    const n = tarjetaSeg(M.segEfectivo(orig, v)); card.replaceWith(n); card = n;
  };
  card = h('div', { class: 'item seg ' + (e.verificado_hoy ? 'hecho' : '') + (e.cambiado ? ' cambiado' : '') },
    h('div', { class: 'tarjeta-sub' }, `Fila ${e.fila} · ${e.Fecha} · ${e.Sistema || '—'} · ${e.Elemento || '—'} · ${e.Tipo || '—'}`),
    h('div', { class: 'seg-item' }, e['Ítem']),
    e['Comemntario(s)'] || e['Comentario(s)'] || e['Comentario(S)'] ? h('div', { class: 'comentario' }, '💬 ' + (e['Comemntario(s)'] || e['Comentario(s)'] || e['Comentario(S)'])) : null,
    h('div', { class: 'seg-controles' },
      boton(e.verificado_hoy ? '✔ Verificado hoy' : 'Verificado hoy', () => set('verificado_hoy', !e.verificado_hoy), 'opcion ' + (e.verificado_hoy ? 'elegido si' : ''), { disabled: ro }),
      h('span', { class: 'tarjeta-sub' }, `antes: ${e.Verificado || '—'}`)),
    h('div', { class: 'seg-controles' },
      h('span', { class: 'etiqueta' }, 'Vigente'), siNo(e.Vigente, (x) => set('Vigente', x), ro),
      h('span', { class: 'etiqueta' }, 'A Anexo'), siNo(e['A Anexo'], (x) => set('A Anexo', x), ro)),
    e.cambiado ? h('div', { class: 'chip' }, 'cambiado en esta visita') : null);
  return card;
}

function tarjetaNuevo(n) {
  const v = E.visita, p = E.paquete, ro = soloLectura();
  const op = p.seguimientos.opciones || {};
  const idLista = 'elementos-' + n.id;
  const obs = v.explicativo.find(o => o.seguimiento === n.id);
  let card;
  const set = (c, val, redib = true) => {
    n[c] = val; if (c === 'Ítem' && obs) obs.texto = val;
    if (c === 'A Anexo' && val === 'No' && obs) obs.condicion = false;
    v.condiciones_armadas = false;
    guardarVisita();
    if (redib) { const x = tarjetaNuevo(n); card.replaceWith(x); card = x; }
  };
  card = h('div', { class: 'item nuevo', 'data-nuevo': n.id },
    h('div', { class: 'etiqueta' }, 'Sistema'),
    h('div', { class: 'fila-botones' }, (op.Sistema || ['Maquina', 'Montante', 'Señales']).map(x => boton(x, () => set('Sistema', x), 'chico ' + (n.Sistema === x ? 'elegido' : 'secundario'), { disabled: ro }))),
    h('div', { class: 'etiqueta' }, 'Elemento'),
    h('input', { class: 'campo', list: idLista, value: n.Elemento, disabled: ro, onchange: (e) => set('Elemento', e.target.value.trim(), false) }),
    h('datalist', { id: idLista }, (op.Elemento || []).map(x => h('option', { value: x }))),
    h('div', { class: 'etiqueta' }, 'Ítem (texto del seguimiento)' + (obs ? ' — vinculado a la observación' : '')),
    h('textarea', { class: 'campo', rows: 3, disabled: ro, oninput: (e) => set('Ítem', e.target.value, false) }, n['Ítem']),
    h('div', { class: 'etiqueta' }, 'Tipo'),
    h('div', { class: 'fila-botones' }, (op.Tipo || []).map(x => boton(x, () => set('Tipo', x), 'chico ' + (n.Tipo === x ? 'elegido' : 'secundario'), { disabled: ro }))),
    h('div', { class: 'seg-controles' },
      h('span', { class: 'etiqueta' }, 'Vigente'), siNo(n.Vigente, (x) => set('Vigente', x), ro),
      h('span', { class: 'etiqueta' }, 'A Anexo'), siNo(n['A Anexo'], (x) => set('A Anexo', x), ro)),
    h('p', { class: 'ayuda' }, n['A Anexo'] === 'No' ? 'Interno: no lo ve el cliente.' : 'Va al Anexo: lo lee el cliente. Nada interno ni comprometedor.'),
    ro ? null : boton('🗑 Borrar ítem nuevo', () => {
      if (!confirmar('¿Borrar este ítem nuevo?')) return;
      v.seg_nuevos = v.seg_nuevos.filter(x => x !== n);
      if (obs) obs.seguimiento = null;
      guardarVisita(); pantallaSeguimientos();
    }, 'peligro chico'));
  return card;
}

// ================================================================== CONDICIONES RELEVANTES

function pantallaCondiciones() {
  const v = E.visita, p = E.paquete, ro = soloLectura();
  const max = M.maxCondiciones(p);
  const modo = (p.cliente.condiciones_relevantes || {}).modo || 'novedades';
  if (!v.condiciones_armadas && !ro && v.condiciones.length === 0) {
    v.condiciones = M.condicionesIniciales(v, p); v.condiciones_armadas = true; guardarVisita();
  }
  const cands = M.candidatosCondiciones(v, p).filter(c => !v.condiciones.some(x => x.origen === c.origen || x.texto === c.texto));
  const refs = form().explicativo.refs;
  const mover = (i, d) => { const a = v.condiciones; [a[i], a[i + d]] = [a[i + d], a[i]]; guardarVisita(); pantallaCondiciones(); };

  montar(
    barra('Condiciones relevantes', '/v/' + v.visita_id),
    h('main', { class: 'contenido' },
      ro ? bannerCerrada() : null,
      h('p', { class: 'ayuda' }, `Esto lo lee el cliente en el registro. Entran ${max} filas. Criterio de este cliente: ${modo === 'repetir_vigentes_anexo' ? 'repetir todos los vigentes que van al Anexo, con el mismo texto, más las novedades' : 'las novedades de la visita'}. Nunca "todo OK" ni notas internas.`),
      h('h2', {}, `Van al registro (${v.condiciones.length}/${max})`),
      v.condiciones.length > max ? h('div', { class: 'alerta' }, `⚠ Hay ${v.condiciones.length} y entran ${max}. Sacá o uní alguna.`) : null,
      v.condiciones.map((c, i) => h('div', { class: 'item' },
        h('div', { class: 'fila-botones' }, refs.map(r => boton(r, () => { c.ref = r; guardarVisita(); pantallaCondiciones(); }, 'chico ' + (c.ref === r ? 'elegido' : 'secundario'), { disabled: ro }))),
        h('textarea', { class: 'campo', rows: 2, disabled: ro, oninput: (e) => { c.texto = e.target.value; guardarVisita(); } }, c.texto),
        ro ? null : h('div', { class: 'fila-botones' },
          boton('↑', () => mover(i, -1), 'secundario chico', { disabled: i === 0 }),
          boton('↓', () => mover(i, 1), 'secundario chico', { disabled: i === v.condiciones.length - 1 }),
          boton('Quitar', () => { v.condiciones.splice(i, 1); guardarVisita(); pantallaCondiciones(); }, 'peligro chico')))),
      h('h2', {}, 'Para agregar'),
      cands.length ? cands.map(c => h('div', { class: 'item ' + (c.interno ? 'oculto-cond' : '') },
        h('div', { class: 'tarjeta-sub' }, `${c.fuente} · ref ${c.ref}`),
        h('div', {}, c.texto),
        c.interno ? h('span', { class: 'chip' }, 'Interno: no va al cliente')
          : boton('+ Agregar', () => { v.condiciones.push({ ref: c.ref, texto: c.texto, origen: c.origen }); guardarVisita(); pantallaCondiciones(); }, 'secundario chico', { disabled: ro })))
        : h('p', { class: 'vacio' }, 'No hay más candidatos.'),
      ro ? null : h('div', { class: 'fila-botones separado' },
        boton('↺ Rearmar según el criterio del cliente', () => {
          if (!confirmar('Se reemplaza la lista actual. ¿Seguir?')) return;
          v.condiciones = M.condicionesIniciales(v, p); v.condiciones_armadas = true; guardarVisita(); pantallaCondiciones();
        }, 'secundario')),
      h('div', { class: 'fila-botones separado' }, boton('Revisión y cierre →', () => ir(`/v/${v.visita_id}/rev`), 'primario grande'))));
}

// ================================================================== REVISIÓN Y CIERRE

function pantallaRevision() {
  const v = E.visita, p = E.paquete, ro = soloLectura();
  const { faltan, alertas, avisos } = M.pendientes(v, p);
  const destino = (x) => {
    if (x.destino === 'encabezado') return ir('/v/' + v.visita_id);
    if (['seguimientos', 'explicativo', 'condiciones'].includes(x.destino)) return ir(`/v/${v.visita_id}/${{ seguimientos: 'seg', explicativo: 'obs', condiciones: 'cond' }[x.destino]}`);
    E.irA = x.clave; ir(`/v/${v.visita_id}/s/${encodeURIComponent(x.destino)}`);
  };
  const nVer = Object.values(v.seg_cambios).filter(c => c.verificado_hoy).length;
  const nCamb = Object.values(v.seg_cambios).filter(c => c.Vigente || c['A Anexo']).length;
  const puede = !faltan.length && !alertas.length;

  montar(
    barra('Revisión y cierre', '/v/' + v.visita_id),
    h('main', { class: 'contenido' },
      ro ? bannerCerrada() : null,
      h('section', { class: 'bloque' },
        h('div', {}, `Seguimientos: ${nVer} verificados hoy, ${nCamb} con cambios, ${v.seg_nuevos.length} nuevos.`),
        h('div', {}, `Observaciones: ${v.explicativo.length}. Condiciones relevantes: ${v.condiciones.length}/${M.maxCondiciones(p)}.`)),
      h('h2', {}, faltan.length ? `Falta responder (${faltan.length})` : '✔ Todo respondido'),
      faltan.map(x => h('button', { class: 'seccion-link pendiente', type: 'button', onclick: () => destino(x) }, h('span', {}, x.texto), h('span', {}, '→'))),
      alertas.length ? [h('h2', {}, `Diferencias grandes sin confirmar (${alertas.length})`),
        alertas.map(x => h('div', { class: 'item con-alerta' }, h('div', {}, x.texto),
          h('div', { class: 'fila-botones' },
            boton('Ver', () => destino(x), 'secundario chico'),
            boton('Sí, está bien', () => { v.respuestas[x.clave].confirmado = true; guardarVisita(); pantallaRevision(); }, 'secundario chico', { disabled: ro }))))] : null,
      avisos.length ? [h('h2', {}, 'Para tener en cuenta'), avisos.map(a => h('div', { class: 'item raro' }, a))] : null,
      ro ? null : h('div', { class: 'fila-botones separado' },
        boton(puede ? '🔒 Cerrar visita' : 'Cerrar visita (faltan datos)', async () => {
          if (!confirmar('Al cerrar, la planilla queda solo lectura y lista para exportar. ¿Cerrar?')) return;
          v.estado = 'cerrada'; v.cierre = ahora();
          await guardarVisita(true);
          aviso('Visita cerrada');
          pantallaRevision();
        }, 'primario grande', { disabled: !puede }))));
}

// ================================================================== EXPORTAR

function descargar(nombre, texto) {
  const url = URL.createObjectURL(new Blob([texto], { type: 'application/json' }));
  const a = h('a', { href: url, download: nombre });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

async function exportarVisita(v) {
  const p = E.paquetes.find(x => x.paquete_id === v.paquete_id);
  const res = M.armarResultado(v, p);
  const nombre = M.nombreResultado(res);
  const texto = JSON.stringify(res, null, 2);
  const archivo = new File([texto], nombre, { type: 'application/json' });
  let ok = false;
  try {
    if (navigator.canShare && navigator.canShare({ files: [archivo] })) {
      await navigator.share({ files: [archivo], title: nombre });
      ok = true;
    }
  } catch (e) {
    if (e.name === 'AbortError') return aviso('Exportación cancelada', 'error');
  }
  if (!ok) { descargar(nombre, texto); ok = true; aviso('Descargado en la carpeta Descargas. Subilo a Drive › Relevamiento › 2 Resultados.'); }
  v.exportada = ahora(); v.estado = 'exportada';
  await db.guardar('visitas', v);
  await cargarTodo();
  if (ok) aviso('Exportado: ' + nombre);
  enrutar();
}

async function exportarRespaldo() {
  const datos = { tipo: 'respaldo', generado: ahora(), app_version: M.APP_VERSION, visitas: await db.todos('visitas') };
  descargar(`respaldo_relevamiento_${hoyISO()}.json`, JSON.stringify(datos, null, 2));
}

// ================================================================== arranque

function registrarSW() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('./sw.js').then(reg => {
    const avisar = (w) => {
      const b = h('div', { class: 'banner actualizar' }, 'Hay una versión nueva de la app. ',
        boton('Actualizar', () => { w.postMessage('activar'); }, 'primario chico'));
      document.body.append(b);
    };
    if (reg.waiting && navigator.serviceWorker.controller) avisar(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) avisar(w); });
    });
  }).catch(() => {});
  // Recargar solo cuando se activa una versión NUEVA (no la primera vez que se instala).
  const habiaVersion = !!navigator.serviceWorker.controller;
  let recargando = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (habiaVersion && !recargando) { recargando = true; location.reload(); } });
}

async function iniciar() {
  aplicarTema();
  await cargarTodo();
  pedirPersistencia();
  window.addEventListener('hashchange', enrutar);
  enrutar();
  registrarSW();
}

iniciar().catch(e => { document.getElementById('app').textContent = 'Error al iniciar: ' + e.message; });

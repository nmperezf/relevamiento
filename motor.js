// Lógica de formularios: qué campos se piden, qué falta, alertas y armado del archivo de resultado.
// No depende de la pantalla: se puede probar sola.

export const APP_VERSION = '1.0.1';
export const SCHEMA_VERSION = 1;

export const SALIDAS = { na: 'N/A', sd: 's/d', no_se_pudo: 'No se pudo' };

// ------------------------------------------------------------------ campos

export function itemVisible(item, respuestas) {
  if (!item.mostrar_si) return true;
  return Object.entries(item.mostrar_si).every(([id, val]) => respuestas[id] && respuestas[id].v === val);
}

// Claves de respuesta de un ítem: "id" o "id@1"/"id@2" en las secciones de dos controles.
export function clavesItem(seccion, item) {
  if (item.tipo === 'instruccion') return [];
  return seccion.layout === 'dos_controles' ? [item.id + '@1', item.id + '@2'] : [item.id];
}

export function respondida(r) {
  if (!r) return false;
  if (r.estado) return true;
  return r.v !== undefined && r.v !== null && r.v !== '';
}

export function clavesRequeridas(form, respuestas) {
  const out = [];
  for (const s of form.secciones) {
    for (const it of s.items) {
      if (!itemVisible(it, respuestas)) continue;
      for (const k of clavesItem(s, it)) out.push({ clave: k, seccion: s, item: it });
    }
  }
  return out;
}

export function progresoSeccion(seccion, respuestas) {
  let total = 0, hechas = 0;
  for (const it of seccion.items) {
    if (!itemVisible(it, respuestas)) continue;
    for (const k of clavesItem(seccion, it)) { total++; if (respondida(respuestas[k])) hechas++; }
  }
  return { total, hechas };
}

export function referencia(paquete, clave) {
  const refs = paquete.referencias || {};
  if (refs[clave]) return refs[clave];
  const base = clave.split('@')[0];
  return refs[base] || refs[base + '@1'] || null;
}

// Diferencia grande contra la referencia del mes anterior.
export function alerta(item, clave, r, paquete) {
  if (!r || r.estado || typeof r.v !== 'number' || !item.alerta_pct) return null;
  const ref = referencia(paquete, clave);
  if (!ref || typeof ref.valor !== 'number' || ref.valor === 0) return null;
  const pct = Math.abs(r.v - ref.valor) / Math.abs(ref.valor) * 100;
  if (pct <= item.alerta_pct) return null;
  return { pct: Math.round(pct), ref };
}

// Respuesta distinta a la esperada (por ejemplo "Ausencia de Fugas" = NO).
export function fueraDeLoNormal(item, r) {
  return !!(item.ok && r && !r.estado && (r.v === 'si' || r.v === 'no') && r.v !== item.ok);
}

// ------------------------------------------------------------------ seguimientos

export function claveSeg(f) { return f.fila + '|' + f.huella; }

// Fila de Seguimientos con los cambios de esta visita aplicados.
export function segEfectivo(fila, visita) {
  const c = visita.seg_cambios[claveSeg(fila)] || {};
  return {
    ...fila,
    Vigente: c.Vigente ?? fila.Vigente,
    'A Anexo': c['A Anexo'] ?? fila['A Anexo'],
    verificado_hoy: !!c.verificado_hoy,
    cambiado: Object.keys(c).length > 0,
  };
}

const VACIAS = new Set(['de', 'la', 'el', 'en', 'los', 'las', 'con', 'por', 'para', 'del', 'que', 'una', 'uno', 'sin', 'se', 'al', 'y', 'a', 'o']);
export function normalizar(t) {
  return (t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}
function palabras(t) {
  return new Set(normalizar(t).split(/[^a-z0-9]+/).filter(w => w.length >= 3 && !VACIAS.has(w)));
}

// Seguimientos existentes parecidos a un texto (para no duplicar).
export function parecidos(texto, filas, max = 3) {
  const p = palabras(texto);
  if (p.size === 0) return [];
  return filas
    .map(f => {
      const q = palabras(f['Ítem']);
      let comunes = 0; for (const w of p) if (q.has(w)) comunes++;
      return { fila: f, puntaje: comunes / Math.min(p.size, Math.max(q.size, 1)) };
    })
    .filter(x => x.puntaje >= 0.34)
    .sort((a, b) => b.puntaje - a.puntaje)
    .slice(0, max);
}

export const CAMPOS_NUEVO_SEG = ['Sistema', 'Elemento', 'Ítem', 'Tipo', 'Vigente', 'A Anexo'];

export function elementoPorRef(ref) {
  return { J: 'Bomba jockey', E1: 'Electrobomba', E2: 'Electrobomba 2', M1: 'Motobomba', EG: 'Sala bombas', ECA: 'ECAs', BIE: 'BIEs' }[ref] || '';
}
export function refPorElemento(el) {
  const n = normalizar(el);
  if (n.includes('jockey')) return 'J';
  if (n.includes('electrobomba 2')) return 'E2';
  if (n.includes('electrobomba')) return 'E1';
  if (n.includes('motobomba') || n.includes('motor') || n.includes('bateria') || n.includes('controlador mb')) return 'M1';
  if (n.includes('bie')) return 'BIE';
  if (n.includes('eca') || n.includes('flow')) return 'ECA';
  return 'EG';
}

// ------------------------------------------------------------------ condiciones relevantes

export function maxCondiciones(paquete) {
  const f = (paquete.cliente.condiciones_relevantes || {}).filas || [39, 42];
  return f[1] - f[0] + 1;
}

// Candidatos para "Condiciones relevantes" (lo que lee el cliente: solo A Anexo = Si).
export function candidatosCondiciones(visita, paquete) {
  const out = [];
  for (const o of visita.explicativo) {
    const nuevo = o.seguimiento ? visita.seg_nuevos.find(n => n.id === o.seguimiento) : null;
    const exist = o.existente ? paquete.seguimientos.filas.find(f => claveSeg(f) === o.existente) : null;
    const anexo = nuevo ? nuevo['A Anexo'] : exist ? segEfectivo(exist, visita)['A Anexo'] : 'Si';
    out.push({ origen: 'obs:' + o.id, ref: o.ref, texto: exist ? exist['Ítem'] : o.texto, interno: anexo !== 'Si', fuente: 'Observación de hoy' });
  }
  for (const n of visita.seg_nuevos) {
    if (visita.explicativo.some(o => o.seguimiento === n.id)) continue;
    out.push({ origen: 'nuevo:' + n.id, ref: refPorElemento(n.Elemento), texto: n['Ítem'], interno: n['A Anexo'] !== 'Si', fuente: 'Seguimiento nuevo' });
  }
  for (const f of paquete.seguimientos.filas) {
    const e = segEfectivo(f, visita);
    if (e.Vigente !== 'Si' || e['A Anexo'] !== 'Si') continue;
    if (out.some(c => c.texto === f['Ítem'])) continue;
    out.push({ origen: 'fila:' + claveSeg(f), ref: refPorElemento(f.Elemento), texto: f['Ítem'], interno: false, fuente: 'Vigente ' + (f.Fecha || '') });
  }
  return out;
}

export function condicionesIniciales(visita, paquete) {
  const modo = (paquete.cliente.condiciones_relevantes || {}).modo || 'novedades';
  const cands = candidatosCondiciones(visita, paquete).filter(c => !c.interno);
  const elegidos = modo === 'repetir_vigentes_anexo'
    ? cands
    : cands.filter(c => c.origen.startsWith('obs:') && visita.explicativo.find(o => 'obs:' + o.id === c.origen)?.condicion);
  return elegidos.slice(0, maxCondiciones(paquete)).map(c => ({ ref: c.ref, texto: c.texto, origen: c.origen }));
}

// ------------------------------------------------------------------ revisión y resultado

export function pendientes(visita, paquete) {
  const form = paquete.formularios.find(f => f.formulario === visita.formulario);
  const faltan = [], alertas = [], avisos = [];
  if (!visita.tecnico) faltan.push({ texto: 'Técnico a cargo de las pruebas', destino: 'encabezado' });
  if (!visita.fecha) faltan.push({ texto: 'Fecha', destino: 'encabezado' });
  for (const { clave, seccion, item } of clavesRequeridas(form, visita.respuestas)) {
    const r = visita.respuestas[clave];
    if (!respondida(r)) {
      faltan.push({ texto: `${seccion.titulo} · ${item.texto}${clave.includes('@') ? (clave.endsWith('@1') ? ' (1er control)' : ' (2do control)') : ''}`, destino: seccion.id, clave });
      continue;
    }
    const a = alerta(item, clave, r, paquete);
    if (a && !r.confirmado) alertas.push({ texto: `${item.texto}: ${r.v} (antes ${a.ref.valor}, ${a.pct} %)`, destino: seccion.id, clave });
  }
  for (const n of visita.seg_nuevos) {
    const sin = CAMPOS_NUEVO_SEG.filter(c => !(n[c] || '').trim());
    if (sin.length) faltan.push({ texto: `Seguimiento nuevo "${(n['Ítem'] || '').slice(0, 40)}": falta ${sin.join(', ')}`, destino: 'seguimientos' });
  }
  for (const o of visita.explicativo) {
    if (!(o.texto || '').trim()) faltan.push({ texto: 'Observación sin texto', destino: 'explicativo' });
  }
  // Coherencia Anotaciones (XX-A) con Condiciones relevantes
  for (const eq of form.equipos) {
    const r = visita.respuestas[eq + '.est.anotaciones'];
    const tiene = visita.condiciones.some(c => c.ref.split('/').map(x => x.trim()).includes(eq));
    if (r && r.v === 'si' && !tiene) avisos.push(`${eq}-A Anotaciones = SI, pero no hay ninguna condición relevante con ref ${eq}.`);
    if (r && r.v === 'no' && tiene) avisos.push(`Hay una condición relevante con ref ${eq}, pero ${eq}-A Anotaciones = NO.`);
  }
  if (visita.condiciones.length > maxCondiciones(paquete)) faltan.push({ texto: `Condiciones relevantes: hay ${visita.condiciones.length} y entran ${maxCondiciones(paquete)}`, destino: 'condiciones' });
  return { faltan, alertas, avisos };
}

export function armarResultado(visita, paquete) {
  const form = paquete.formularios.find(f => f.formulario === visita.formulario);
  const respuestas = {};
  for (const s of form.secciones) {
    for (const it of s.items) {
      const vis = itemVisible(it, visita.respuestas);
      for (const k of clavesItem(s, it)) {
        const r = visita.respuestas[k];
        if (!vis) { respuestas[k] = { estado: 'na', auto: true }; continue; }
        const o = {};
        if (r.estado) o.estado = r.estado; else o.v = r.v;
        if (r.txt) o.txt = r.txt;
        if (r.coment) o.coment = r.coment;
        respuestas[k] = o;
      }
    }
  }
  const cambios = Object.entries(visita.seg_cambios)
    .filter(([, c]) => Object.keys(c).length)
    .map(([k, c]) => {
      const [fila, huella] = k.split('|');
      const o = { fila: Number(fila), huella };
      if (c.verificado_hoy) o.verificado_hoy = true;
      if (c.Vigente) o.Vigente = c.Vigente;
      if (c['A Anexo']) o['A Anexo'] = c['A Anexo'];
      return o;
    });
  return {
    schema_version: SCHEMA_VERSION,
    tipo: 'resultado',
    visita_id: visita.visita_id,
    revision: visita.revision,
    paquete_id: visita.paquete_id,
    cliente_id: paquete.cliente.id,
    cliente: paquete.cliente.nombre,
    formulario: form.formulario,
    formulario_version: form.version,
    referencia: form.referencia,
    fecha: visita.fecha,
    tecnico: visita.tecnico,
    inicio: visita.inicio,
    cierre: visita.cierre,
    app_version: APP_VERSION,
    unidad_presion: paquete.cliente.unidad_presion,
    respuestas,
    explicativo: visita.explicativo.map(o => ({
      ref: o.ref, texto: o.texto,
      ...(o.seguimiento ? { seguimiento: o.seguimiento } : {}),
      ...(o.existente ? { existente: o.existente } : {}),
    })),
    condiciones_relevantes: visita.condiciones.map(c => ({ ref: c.ref, texto: c.texto, origen: c.origen })),
    seguimientos: {
      hoja: paquete.seguimientos.hoja,
      cambios,
      nuevos: visita.seg_nuevos.map(n => {
        const o = { id: n.id };
        for (const c of CAMPOS_NUEVO_SEG) o[c] = n[c];
        if (n.verificado_hoy !== false) o.verificado_hoy = true;
        return o;
      }),
    },
  };
}

export function nombreResultado(res) {
  return `${res.cliente_id}_${res.fecha}_${res.formulario}_resultado_r${res.revision}.json`;
}

// Almacenamiento local en la tablet (IndexedDB). Nada de esto sale del dispositivo salvo al exportar.
const NOMBRE = 'relevamiento';
const VERSION = 1;
let _db = null;

function abrir() {
  if (_db) return Promise.resolve(_db);
  return new Promise((ok, mal) => {
    const req = indexedDB.open(NOMBRE, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('paquetes')) db.createObjectStore('paquetes', { keyPath: 'paquete_id' });
      if (!db.objectStoreNames.contains('visitas')) db.createObjectStore('visitas', { keyPath: 'visita_id' });
    };
    req.onsuccess = () => { _db = req.result; ok(_db); };
    req.onerror = () => mal(req.error);
  });
}

async function tx(store, modo, fn) {
  const db = await abrir();
  return new Promise((ok, mal) => {
    const t = db.transaction(store, modo);
    const s = t.objectStore(store);
    let res;
    Promise.resolve(fn(s)).then(r => { res = r; });
    t.oncomplete = () => ok(res);
    t.onerror = () => mal(t.error);
    t.onabort = () => mal(t.error);
  });
}

function reqP(r) {
  return new Promise((ok, mal) => { r.onsuccess = () => ok(r.result); r.onerror = () => mal(r.error); });
}

export const db = {
  todos: (store) => tx(store, 'readonly', s => reqP(s.getAll())),
  obtener: (store, clave) => tx(store, 'readonly', s => reqP(s.get(clave))),
  guardar: (store, obj) => tx(store, 'readwrite', s => reqP(s.put(obj))),
  borrar: (store, clave) => tx(store, 'readwrite', s => reqP(s.delete(clave))),
};

// Pide al navegador que no borre los datos si falta espacio.
export async function pedirPersistencia() {
  try {
    if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist();
  } catch (e) { /* sin soporte */ }
  return false;
}

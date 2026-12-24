// The whole library is one IndexedDB record: localStorage is too small for a long list.
const open = () => new Promise((resolve, reject) => {
  const req = indexedDB.open('shelf', 1);
  req.onupgradeneeded = () => req.result.createObjectStore('kv');
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

async function run(mode, action) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('kv', mode);
    const req = action(tx.objectStore('kv'));
    tx.oncomplete = () => { db.close(); resolve(req.result); };
    tx.onabort = tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

export const load = () => run('readonly', s => s.get('state'));
export const save = state => run('readwrite', s => s.put(state, 'state'));

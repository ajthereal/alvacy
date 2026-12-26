/* saved.js - the copy kept on the phone (IndexedDB), so the app can show the last screen before the server
   answers. Nothing here may ever block or break the app: every call is wrapped and gives up after 300 ms, and one
   time-out switches the storage off for the rest of the page load.
   get(store, key)  put(store, key, value)  clear(store)  wipe()      stores: 'data' (rows), 'urls' (photo links) */
const STORES = ['data', 'urls'];
let opening = null, dead = false;

function open() {
  return (opening ||= new Promise((resolve, reject) => {
    const q = indexedDB.open('transform-saved', 1);
    q.onupgradeneeded = () => STORES.forEach((s) => q.result.createObjectStore(s));
    q.onsuccess = () => resolve(q.result);
    q.onerror = () => reject(q.error);
  }));
}
// transactions are created in the order of the calls, so a clear() never overtakes a later put()
async function run(store, mode, work) {
  if (dead) return undefined;
  let timer;
  try {
    return await Promise.race([
      open().then((db) => new Promise((resolve, reject) => {
        const tx = db.transaction(store, mode);
        const request = work(tx.objectStore(store));
        tx.oncomplete = () => resolve(request.result);
        tx.onerror = tx.onabort = () => reject(tx.error);
      })),
      new Promise((_, reject) => { timer = setTimeout(() => { dead = true; reject(new Error('IndexedDB did not answer')); }, 300); }),
    ]);
  } catch (e) {
    console.warn('Saved copy not available:', e);
    return undefined;
  } finally { clearTimeout(timer); }
}
export const get = (store, key) => run(store, 'readonly', (s) => s.get(key));
export const put = (store, key, value) => run(store, 'readwrite', (s) => s.put(value, key));
export const clear = (store) => run(store, 'readwrite', (s) => s.clear());
// for privacy: try even after a time-out
export async function wipe() { dead = false; await Promise.all(STORES.map(clear)); }

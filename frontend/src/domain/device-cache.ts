/**
 * Large data of this device (GPS lines, saved routes with their map), kept in IndexedDB because localStorage is too small.
 * Never the only copy of a training: without IndexedDB, or when the phone clears it, everything still works online.
 */
const NAME = 'workout-tracker-cache'
const STORE = 'data'

let opening: Promise<IDBDatabase | null> | null = null

function open(): Promise<IDBDatabase | null> {
  opening ??= new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null)
      return
    }
    try {
      const request = indexedDB.open(NAME, 1)
      request.onupgradeneeded = () => request.result.createObjectStore(STORE)
      request.onsuccess = () => { resolve(request.result) }
      request.onerror = () => { resolve(null) }
      request.onblocked = () => { resolve(null) }
    } catch {
      resolve(null)
    }
  })
  return opening
}

function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  return open().then((db) => db && new Promise<T | null>((resolve) => {
    try {
      const transaction = db.transaction(STORE, mode)
      const request = action(transaction.objectStore(STORE))
      transaction.oncomplete = () => { resolve(request.result) }
      transaction.onerror = () => { resolve(null) }
      transaction.onabort = () => { resolve(null) }
    } catch {
      resolve(null)
    }
  }))
}

export const readCache = <T>(key: string): Promise<T | null> => run<T | undefined>('readonly', (store) => store.get(key) as IDBRequest<T | undefined>).then((value) => value ?? null)
/** Whether it was stored: a full phone refuses. */
export const writeCache = (key: string, value: unknown): Promise<boolean> => run('readwrite', (store) => store.put(value, key)).then((stored) => stored !== null)
export async function dropCache(key: string): Promise<void> {
  await run('readwrite', (store) => store.delete(key))
}

const DB_NAME = 'pokemon-dictionary-data';
const DB_VERSION = 1;
const STORE = 'cache';
const KEY = 'pokemons';

function openDatabase() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB를 사용할 수 없습니다.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'key' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB 열기 실패'));
    request.onblocked = () => reject(new Error('IndexedDB가 다른 탭에서 사용 중입니다.'));
  });
}

function runTransaction(mode, executor) {
  return openDatabase().then(
    (db) =>
      new Promise((resolve, reject) => {
        let tx;
        try {
          tx = db.transaction(STORE, mode);
        } catch (err) {
          db.close();
          reject(err);
          return;
        }
        const store = tx.objectStore(STORE);
        let result;
        try {
          result = executor(store);
        } catch (err) {
          db.close();
          reject(err);
          return;
        }
        tx.oncomplete = () => {
          db.close();
          resolve(result && typeof result === 'object' && 'result' in result ? result.result : result);
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error || new Error('IndexedDB 트랜잭션 실패'));
        };
        tx.onabort = () => {
          db.close();
          reject(tx.error || new Error('IndexedDB 트랜잭션 취소'));
        };
      }),
  );
}

export async function getDataCache() {
  try {
    const request = await runTransaction('readonly', (store) => store.get(KEY));
    if (!request?.data?.length) return null;
    return request;
  } catch {
    return null;
  }
}

export async function putDataCache(record) {
  try {
    await runTransaction('readwrite', (store) => store.put({ ...record, key: KEY }));
    return true;
  } catch {
    return false;
  }
}

export async function clearDataCache() {
  try {
    await runTransaction('readwrite', (store) => store.delete(KEY));
    return true;
  } catch {
    return false;
  }
}

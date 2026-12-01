import { applyFleet, emptyFleet, type FleetAction, type FleetBook } from './fleet';

interface Change {
  revision: number;
  action: FleetAction;
}
export function fleetTransaction(change?: Change): Promise<FleetBook> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('xeom-fleet', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('seasons');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('seasons', change ? 'readwrite' : 'readonly');
      const store = tx.objectStore('seasons');
      const read = store.get('current');
      let book: FleetBook;
      let failure: unknown;
      read.onsuccess = () => {
        try {
          book = read.result ?? emptyFleet();
          if (change) {
            if (book.revision !== change.revision)
              throw new Error('Đội xe đã cập nhật ở cửa sổ khác. Kiểm tra lại lệnh.');
            book = applyFleet(book, change.action);
            store.put(book, 'current');
          }
        } catch (error) {
          failure = error;
          tx.abort();
        }
      };
      tx.onabort = () => {
        db.close();
        reject(failure ?? tx.error);
      };
      tx.oncomplete = () => {
        db.close();
        resolve(book);
      };
    };
  });
}

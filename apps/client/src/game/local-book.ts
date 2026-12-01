/** Apply a revision-checked change in the same IndexedDB transaction that read the book. */
export function localBook<T extends { revision: number }>(
  database: string,
  storeName: string,
  initial: () => T,
  change?: { revision: number; apply: (book: T) => T; conflict: string },
  options: { key?: IDBValidKey; validate?: (book: T) => void } = {},
): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(database, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(storeName);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(storeName, change ? 'readwrite' : 'readonly');
      const store = tx.objectStore(storeName);
      const key = options.key ?? 'current';
      const read = store.get(key);
      let book: T;
      let failure: unknown;
      read.onsuccess = () => {
        try {
          book = read.result ?? initial();
          options.validate?.(book);
          if (change) {
            if (book.revision !== change.revision) throw new Error(change.conflict);
            book = change.apply(book);
            store.put(book, key);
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

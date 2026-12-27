import { openDB, type IDBPDatabase } from 'idb';
import { DB_NAME, DB_VERSION, STORAGE_KEY, STORE_NAME } from './constants';
import type { AppData } from '../types';

export interface StorageAdapter {
  load(): Promise<AppData | null>;
  save(data: AppData): Promise<void>;
}

interface TasksDbSchema {
  state: {
    key: string;
    value: AppData;
  };
}

/** Persistent storage backed by IndexedDB. Data never leaves the browser. */
export function createIndexedDbStorage(): StorageAdapter {
  let dbPromise: Promise<IDBPDatabase<TasksDbSchema>> | null = null;

  function getDb() {
    if (!dbPromise) {
      dbPromise = openDB<TasksDbSchema>(DB_NAME, DB_VERSION, {
        upgrade(db) {
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME);
          }
        },
      }).catch((error: unknown) => {
        dbPromise = null;
        throw error;
      });
    }
    return dbPromise;
  }

  return {
    async load() {
      const db = await getDb();
      const stored = await db.get(STORE_NAME, STORAGE_KEY);
      return stored ?? null;
    },
    async save(data) {
      const db = await getDb();
      await db.put(STORE_NAME, data, STORAGE_KEY);
    },
  };
}

/** In-memory adapter used by tests and as a graceful fallback. */
export function createMemoryStorage(initial: AppData | null = null): StorageAdapter {
  let value = initial;
  return {
    async load() {
      return value;
    },
    async save(data) {
      value = data;
    },
  };
}

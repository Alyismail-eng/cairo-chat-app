/**
 * IndexedDB offline outbound queue for Wasel.
 * Automatically persists pending actions while offline and flushes when connectivity returns.
 */
export type QueuedActionType =
  | 'createPost'
  | 'addComment'
  | 'sendLounge'
  | 'sendDm'
  | 'updateProfile'
  | 'createTicket';

export interface QueuedAction {
  id: string;
  type: QueuedActionType;
  payload: Record<string, unknown>;
  createdAt: number;
  retries: number;
}

const DB_NAME = 'wasel_offline_db_v1';
const DB_VERSION = 1;
const STORE_NAME = 'pendingActions';

function openQueueDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB غير مدعوم'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open error'));
  });
}

export async function enqueueOfflineAction(
  type: QueuedActionType,
  payload: Record<string, unknown>
): Promise<QueuedAction> {
  const item: QueuedAction = {
    id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    type,
    payload,
    createdAt: Date.now(),
    retries: 0,
  };
  try {
    const db = await openQueueDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    window.dispatchEvent(new CustomEvent('wasel:queue-changed'));
  } catch {
    // Graceful no-op if storage unavailable
  }
  return item;
}

export async function listQueuedActions(): Promise<QueuedAction[]> {
  try {
    const db = await openQueueDb();
    const items = await new Promise<QueuedAction[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as QueuedAction[]) || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return items.sort((a, b) => a.createdAt - b.createdAt);
  } catch {
    return [];
  }
}

export async function removeQueuedAction(id: string): Promise<void> {
  try {
    const db = await openQueueDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    window.dispatchEvent(new CustomEvent('wasel:queue-changed'));
  } catch {
    // Ignore cleanup errors
  }
}

export async function countQueuedActions(): Promise<number> {
  const items = await listQueuedActions();
  return items.length;
}

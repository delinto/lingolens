import { BatchImageItem } from '../types';

export interface HistorySession {
  id: string;
  title: string;
  section: 'gemini' | 'external';
  updatedAt: number;
  pageCount: number;
  translatedCount: number;
  thumbnailUrl: string;
  items: BatchImageItem[];
}

const DB_NAME = 'lingolens_local_history';
const DB_VERSION = 1;
const STORE_NAME = 'sessions';
export const MAX_HISTORY_SESSIONS = 5;

function openHistoryDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('No se pudo abrir IndexedDB'));
  });
}

async function createSmallThumbnail(dataUrl: string): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const maxSide = 160;
        const ratio = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
        const w = Math.max(1, Math.round(img.naturalWidth * ratio));
        const h = Math.max(1, Math.round(img.naturalHeight * ratio));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.72));
      } catch {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

export async function listHistorySessions(): Promise<HistorySession[]> {
  try {
    const db = await openHistoryDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const rows = (req.result as HistorySession[]) || [];
        rows.sort((a, b) => b.updatedAt - a.updatedAt);
        resolve(rows);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function saveHistorySession(params: {
  id: string;
  section: 'gemini' | 'external';
  items: BatchImageItem[];
}): Promise<HistorySession[]> {
  const { id, section, items } = params;
  if (items.length === 0) return listHistorySessions();

  const translatedCount = items.filter((i) => i.status === 'done').length;
  const first = items[0];
  const title =
    items.length === 1
      ? first.name
      : `${first.name} (+${items.length - 1} más)`;

  const thumbSource = first.translatedUrl || first.originalUrl;
  const thumbnailUrl = await createSmallThumbnail(thumbSource);

  // Strip translatedUrl from stored items to save ~50% storage space;
  // it is cleanly re-rendered from originalUrl + regions when restored.
  const compactItems: BatchImageItem[] = items.map((it) => ({
    ...it,
    translatedUrl: null,
    status: it.status === 'analyzing' ? 'idle' : it.status,
  }));

  const session: HistorySession = {
    id,
    title,
    section,
    updatedAt: Date.now(),
    pageCount: items.length,
    translatedCount,
    thumbnailUrl,
    items: compactItems,
  };

  try {
    const db = await openHistoryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(session);

      const getAllReq = store.getAll();
      getAllReq.onsuccess = () => {
        const all = (getAllReq.result as HistorySession[]) || [];
        all.sort((a, b) => b.updatedAt - a.updatedAt);
        // Keep only the 5 most recent sessions
        for (const old of all.slice(MAX_HISTORY_SESSIONS)) {
          store.delete(old.id);
        }
      };

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore storage errors (e.g. private browsing quota)
  }

  return listHistorySessions();
}

export async function deleteHistorySession(id: string): Promise<HistorySession[]> {
  try {
    const db = await openHistoryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
  return listHistorySessions();
}

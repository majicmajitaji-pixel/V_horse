import type { AudioTrackClip, OverlayClip, TimelineClip } from '../types';

const DB_NAME = 'vhorse_studio_db';
const DB_VERSION = 2;
const STORE_CLIPS = 'clips';
const STORE_OVERLAYS = 'overlay_clips';
const STORE_AUDIOS = 'audio_clips';

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('このブラウザでは IndexedDB が利用できません。'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_CLIPS)) {
        const store = db.createObjectStore(STORE_CLIPS, { keyPath: 'id' });
        store.createIndex('order', 'order', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_OVERLAYS)) {
        db.createObjectStore(STORE_OVERLAYS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_AUDIOS)) {
        const store = db.createObjectStore(STORE_AUDIOS, { keyPath: 'id' });
        store.createIndex('track', 'track', { unique: false });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('IndexedDB のオープンに失敗しました。'));
  });
}

/* =========================================================
   V1 Main Video Clips
   ========================================================= */
export async function loadAllClipsFromDb(): Promise<TimelineClip[]> {
  try {
    const db = await openDatabase();
    return await new Promise<TimelineClip[]>((resolve, reject) => {
      const tx = db.transaction(STORE_CLIPS, 'readonly');
      const store = tx.objectStore(STORE_CLIPS);
      const req = store.getAll();
      req.onsuccess = () => {
        const items = (req.result as TimelineClip[]) || [];
        items.sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
        resolve(items);
      };
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => db.close();
    });
  } catch {
    return [];
  }
}

export async function saveClipToDb(clip: TimelineClip): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_CLIPS, 'readwrite');
    const store = tx.objectStore(STORE_CLIPS);
    store.put(clip);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('クリップの保存に失敗しました。'));
    };
  });
}

export async function saveAllClipsToDb(clips: TimelineClip[]): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_CLIPS, 'readwrite');
    const store = tx.objectStore(STORE_CLIPS);
    clips.forEach((clip, idx) => {
      store.put({ ...clip, order: idx });
    });
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('クリップ一覧の保存に失敗しました。'));
    };
  });
}

export async function deleteClipFromDb(id: string): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_CLIPS, 'readwrite');
    const store = tx.objectStore(STORE_CLIPS);
    store.delete(id);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('クリップの削除に失敗しました。'));
    };
  });
}

export async function clearAllClipsFromDb(): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_CLIPS, 'readwrite');
    tx.objectStore(STORE_CLIPS).clear();
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('クリップの全削除に失敗しました。'));
    };
  });
}

/* =========================================================
   V2 Overlay Image / Video Clips
   ========================================================= */
export async function loadAllOverlayClipsFromDb(): Promise<OverlayClip[]> {
  try {
    const db = await openDatabase();
    return await new Promise<OverlayClip[]>((resolve, reject) => {
      const tx = db.transaction(STORE_OVERLAYS, 'readonly');
      const req = tx.objectStore(STORE_OVERLAYS).getAll();
      req.onsuccess = () => {
        const items = (req.result as OverlayClip[]) || [];
        items.sort((a, b) => a.startTime - b.startTime || a.createdAt - b.createdAt);
        resolve(items);
      };
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => db.close();
    });
  } catch {
    return [];
  }
}

export async function saveOverlayClipToDb(clip: OverlayClip): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_OVERLAYS, 'readwrite');
    tx.objectStore(STORE_OVERLAYS).put(clip);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('V2クリップの保存に失敗しました。'));
    };
  });
}

export async function deleteOverlayClipFromDb(id: string): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_OVERLAYS, 'readwrite');
    tx.objectStore(STORE_OVERLAYS).delete(id);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('V2クリップの削除に失敗しました。'));
    };
  });
}

/* =========================================================
   A1 Voice & A2 BGM/SFX Audio Clips
   ========================================================= */
export async function loadAllAudioClipsFromDb(): Promise<AudioTrackClip[]> {
  try {
    const db = await openDatabase();
    return await new Promise<AudioTrackClip[]>((resolve, reject) => {
      const tx = db.transaction(STORE_AUDIOS, 'readonly');
      const req = tx.objectStore(STORE_AUDIOS).getAll();
      req.onsuccess = () => {
        const items = (req.result as AudioTrackClip[]) || [];
        items.sort((a, b) => a.startTime - b.startTime || a.createdAt - b.createdAt);
        resolve(items);
      };
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => db.close();
    });
  } catch {
    return [];
  }
}

export async function saveAudioClipToDb(clip: AudioTrackClip): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_AUDIOS, 'readwrite');
    tx.objectStore(STORE_AUDIOS).put(clip);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('音声クリップの保存に失敗しました。'));
    };
  });
}

export async function saveManyAudioClipsToDb(clips: AudioTrackClip[]): Promise<void> {
  if (clips.length === 0) return;
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_AUDIOS, 'readwrite');
    const store = tx.objectStore(STORE_AUDIOS);
    clips.forEach((c) => store.put(c));
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('音声クリップ一覧の保存に失敗しました。'));
    };
  });
}

export async function deleteAudioClipFromDb(id: string): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_AUDIOS, 'readwrite');
    tx.objectStore(STORE_AUDIOS).delete(id);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('音声クリップの削除に失敗しました。'));
    };
  });
}

export async function clearEntireTimelineDb(): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_CLIPS, STORE_OVERLAYS, STORE_AUDIOS], 'readwrite');
    tx.objectStore(STORE_CLIPS).clear();
    tx.objectStore(STORE_OVERLAYS).clear();
    tx.objectStore(STORE_AUDIOS).clear();
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('タイムラインの全削除に失敗しました。'));
    };
  });
}

// Update both tracks in a single transaction. A failed write leaves the source intact.
export async function saveTransfer(main: TimelineClip[], overlay: OverlayClip | undefined, id: string) {
  const db = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_CLIPS, STORE_OVERLAYS], 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new Error('移動を保存できませんでした。'));
      try {
        const v1 = tx.objectStore(STORE_CLIPS);
        const v2 = tx.objectStore(STORE_OVERLAYS);
        if (overlay) { v2.add(overlay); v1.delete(id); }
        else v2.delete(id);
        for (const clip of main) {
          if (clip.id === id) v1.add(clip);
          else v1.put(clip);
        }
      } catch (err) { tx.abort(); reject(err); }
    });
  } finally { db.close(); }
}

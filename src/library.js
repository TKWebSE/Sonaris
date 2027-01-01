// 曲・歌詞・譜面の保存。IndexedDB が使えない接続ではメモリーに置き、画面を閉じると消える。
// 音源の削除は利用者が選んだ remove() だけ。容量不足でも自動では消さない。

const STORES = ['tracks', 'audio', 'sheets'];

const settled = (request) =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

const committed = (tx) =>
  new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('保存を中断しました'));
  });

function openDatabase() {
  const request = indexedDB.open('spoootify', 1);
  request.onupgradeneeded = () =>
    STORES.forEach((name) => request.result.createObjectStore(name));
  return settled(request);
}

function databaseLibrary(db) {
  const read = (name, key) =>
    settled(db.transaction(name).objectStore(name).get(key));
  const write = (names, change) => {
    const tx = db.transaction(names, 'readwrite');
    const finished = committed(tx);
    change((name) => tx.objectStore(name));
    return finished;
  };
  return {
    persistent: true,
    tracks: () => settled(db.transaction('tracks').objectStore('tracks').getAll()),
    audio: (id) => read('audio', id),
    sheets: async (id) => (await read('sheets', id)) ?? {},
    // 曲情報と音源は1つの処理で書く。途中で失敗したら両方とも残らない。
    add: (track, blob) =>
      write(['tracks', 'audio'], (store) => {
        store('tracks').add(track, track.id);
        store('audio').add(blob, track.id);
      }),
    // 同じ書き込み処理の中で最新の曲を読み、変更した項目だけを反映する。
    update: async (id, patch) => {
      let changed;
      await write(['tracks'], (store) => {
        const tracks = store('tracks');
        const read = tracks.get(id);
        read.onsuccess = () => {
          if (!read.result) return;
          changed = { ...read.result, ...patch };
          tracks.put(changed, id);
        };
      });
      if (!changed) throw new Error('曲がありません');
      return changed;
    },
    saveSheets: (id, sheets) =>
      write(['sheets'], (store) => store('sheets').put(sheets, id)),
    remove: (id) =>
      write(STORES, (store) => STORES.forEach((name) => store(name).delete(id))),
  };
}

function memoryLibrary() {
  const [tracks, audio, sheets] = STORES.map(() => new Map());
  return {
    persistent: false,
    tracks: async () => [...tracks.values()],
    audio: async (id) => audio.get(id),
    sheets: async (id) => sheets.get(id) ?? {},
    add: async (track, blob) => {
      tracks.set(track.id, track);
      audio.set(track.id, blob);
    },
    update: async (id, patch) => {
      if (!tracks.has(id)) throw new Error('曲がありません');
      const changed = { ...tracks.get(id), ...patch };
      tracks.set(id, changed);
      return changed;
    },
    saveSheets: async (id, value) => void sheets.set(id, value),
    remove: async (id) =>
      [tracks, audio, sheets].forEach((store) => store.delete(id)),
  };
}

// http://192.168.… のような保護されていない接続では、次に開く URL が変わると
// 保存した音源を見つけられず容量だけが残る。そのため端末には書かない。
export async function openLibrary() {
  if (!globalThis.isSecureContext || !globalThis.indexedDB)
    return memoryLibrary();
  try {
    return databaseLibrary(await openDatabase());
  } catch {
    return memoryLibrary();
  }
}

// 同じ中身のファイルは、名前が違っても1曲として扱う。
export async function fingerprint(file, buffer) {
  if (!globalThis.crypto?.subtle)
    return [file.name, file.size, file.lastModified].join('/');
  const hash = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(hash), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
}

export function formatSize(bytes) {
  const units = ['B', 'KB', 'MB', 'GB'];
  let power = 0;
  let value = bytes;
  while (value >= 1000 && power < 3) {
    value /= 1000;
    power++;
  }
  return value.toFixed(power && value < 100 ? 1 : 0) + ' ' + units[power];
}

import { getInfoAsync } from 'expo-file-system/legacy';
import { File, Paths } from 'expo-file-system';
import * as Picker from 'expo-document-picker';

export type Track = { id: string; title: string; artist: string };
export type Session = {
  favorites: string[];
  tracks: Track[];
  id: string;
  order: string[];
  random: boolean;
  repeat: 'off' | 'one' | 'all';
  position: number;
};
const initial: Session = {
  favorites: [],
  tracks: [],
  id: '',
  order: [],
  random: false,
  repeat: 'off',
  position: 0,
};
const local = (name: string) => new File(Paths.document, name);
const owned = (id: string) => /^track-\d+(?:-\d+)*\.mp3$/.test(id);
const main = 'playback.json';
const stage = 'playback.tmp';
const backup = 'playback.bak';
let preserve = false;
let blocked = false;
let recoveringStage = false;

function copies(unreadable?: Set<string>) {
  return Paths.document
    .list()
    .filter((f): f is File => {
      if (!(f instanceof File) || !owned(f.name)) return false;
      try {
        return f.size > 0;
      } catch (error) {
        if (!unreadable) throw error;
        unreadable.add(f.uri);
        return false;
      }
    });
}

function decode(raw: string, files: File[]): Session {
  const d = JSON.parse(raw);
  if (!Array.isArray(d?.tracks)) throw Error('tracks');
  const remaining = new Set(files.map((f) => f.name));
  const tracks: Track[] = [];
  for (const t of d.tracks) {
    if (
      typeof t?.title === 'string' &&
      typeof t.artist === 'string' &&
      remaining.delete(t.id)
    )
      tracks.push({ id: t.id, title: t.title, artist: t.artist });
  }
  for (const id of remaining)
    tracks.push({ id, title: id.slice(0, -4), artist: 'この端末' });
  const ids = tracks.map((t) => t.id);
  const valid = new Set(ids);
  const known = (values: unknown): string[] =>
    Array.isArray(values)
      ? [...new Set(values.filter((v) => valid.has(v)))]
      : [];
  const order = [...new Set([...known(d.order), ...ids])];
  const id = valid.has(d.id) ? d.id : (order[0] ?? '');
  return {
    favorites: known(d.favorites),
    tracks,
    id,
    order,
    random: d.random === true,
    repeat: ['one', 'all'].includes(d.repeat) ? d.repeat : 'off',
    position:
      id && id === d.id && Number.isFinite(d.position) && d.position > 0
        ? d.position
        : 0,
  };
}

export function restore(): Session {
  recoveringStage = false;
  blocked = false;
  preserve = false;
  try {
    const files = copies();
    for (const name of [main, stage, backup]) {
      const file = local(name);
      if (!file.exists) continue;
      try {
        const raw = file.textSync();
        const data = decode(raw, files);
        recoveringStage = name === stage;
        if (name === main) preserve = raw !== JSON.stringify(data);
        return data;
      } catch {
        if (name === main) preserve = true;
      }
    }
    return decode(JSON.stringify(initial), files);
  } catch {
    blocked = true;
    return initial;
  }
}

export function save(data: Session) {
  if (blocked) throw Error('Library unavailable');
  const file = local(main);
  if (file.exists && preserve) {
    file.copySync(local('playback-original-' + Date.now() + '.json'));
  }
  const raw = JSON.stringify(data);
  const tmp = local(stage);
  // Never truncate the only readable snapshot after an interrupted move.
  if (recoveringStage) tmp.copySync(local(backup), { overwrite: true });
  tmp.write(raw);
  if (tmp.textSync() !== raw) throw Error('Incomplete snapshot');
  if (file.exists && !preserve && !recoveringStage)
    file.copySync(local(backup), { overwrite: true });
  tmp.moveSync(file, { overwrite: true });
  preserve = recoveringStage = false;
}

export function removeCopy(id: string) {
  if (!owned(id) || blocked) throw Error('Invalid copy');
  local(id).delete();
}
export function source(id: string) {
  return { uri: new File(Paths.document, id).uri };
}

// Recheck legacy getInfoAsync({ md5: true }) on SDK upgrades.
// SDK 57's File.md5 blocks JS. Both native platforms expose async file info.
async function checksum(file: File) {
  const info = await getInfoAsync(file.uri, { md5: true });
  if (!info.exists || !info.size || !info.md5) throw Error('unreadable');
  return { size: info.size, digest: info.md5 };
}

export async function importMusic() {
  const response = await Picker.getDocumentAsync({
    type: 'audio/mpeg',
    multiple: true,
    copyToCacheDirectory: true,
  });
  const added: Track[] = [];
  let failed = 0;
  let duplicates = 0;
  const unreadable = new Set<string>();
  const existing = response.canceled ? [] : copies(unreadable);
  const digests = new Map<string, string>();
  let serial = 0;
  if (!response.canceled) {
    for (const asset of response.assets) {
      let id: string;
      do {
        id = 'track-' + Date.now() + '-' + serial++ + '.mp3';
      } while (local(id).exists);
      const dest = new File(Paths.document, id);
      const tmp = new File(asset.uri);
      try {
        if (!/\.mp3$/i.test(asset.name)) throw Error('format');
        const { size, digest } = await checksum(tmp);
        let duplicate = false;
        for (const file of existing) {
          // Only an existing candidate may be skipped. Source and destination
          // verification failures still reject this import.
          let hash = digests.get(file.uri);
          try {
            if (file.size !== size) continue;
            if (!hash) {
              const info = await checksum(file);
              if (info.size !== size) throw Error('changed');
              hash = info.digest;
              digests.set(file.uri, hash);
            }
          } catch {
            unreadable.add(file.uri);
            continue;
          }
          if (hash === digest) {
            duplicate = true;
            break;
          }
        }
        if (duplicate) {
          duplicates++;
          continue;
        }
        await tmp.copy(dest);
        const copied = await checksum(dest);
        if (copied.size !== size || copied.digest !== digest)
          throw Error('incomplete');
        digests.set(dest.uri, digest);
        existing.push(dest);
        added.push({
          id,
          title: asset.name.replace(/\.mp3$/i, ''),
          artist: 'この端末',
        });
      } catch {
        failed++;
        try {
          if (dest.exists) dest.delete();
        } catch {}
      } finally {
        try {
          if (
            tmp.uri.startsWith(Paths.cache.uri.replace(/\/?$/, '/')) &&
            tmp.exists
          )
            tmp.delete();
        } catch {}
      }
    }
  }
  return { added, failed, duplicates, unreadable: unreadable.size };
}

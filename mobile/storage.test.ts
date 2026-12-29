import { restore, save, importMusic, removeCopy } from './storage';

const mockDisk = new Map<string, string>();
let mockFail = false;
const mockUnreadable = new Set<string>();
jest.mock('expo-file-system/legacy', () => ({
  getInfoAsync: async (uri: string, options: { md5: boolean }) => {
    if (mockUnreadable.has(uri)) throw Error('read failed');
    const data = mockDisk.get(uri);
    return { exists: !!data, size: data?.length, md5: options.md5 && data };
  },
}));
jest.mock('expo-file-system', () => {
  class File {
    uri: string;
    constructor(path: string, name?: string) {
      this.uri = name ?? path;
    }
    get name() {
      return this.uri;
    }
    get exists() {
      return mockDisk.has(this.uri);
    }
    get size() {
      return mockDisk.get(this.uri)?.length ?? 0;
    }
    get md5() {
      throw Error('synchronous checksum');
    }
    textSync() {
      return mockDisk.get(this.uri)!;
    }
    write(data: string) {
      mockDisk.set(this.uri, data);
    }
    delete() {
      mockDisk.delete(this.uri);
    }
    copySync(file: File) {
      file.write(this.textSync());
    }
    async copy(file: File) {
      if (mockFail) file.write("bad");
      else this.copySync(file);
    }
    moveSync(file: File) {
      if (mockFail) throw Error('interrupted');
      this.copySync(file);
      this.delete();
    }
  }
  return {
    File,
    Paths: {
      document: { list: () => Array.from(mockDisk.keys(), (k) => new File(k)) },
      cache: { uri: 'cache/' },
    },
  };
});
jest.mock('expo-document-picker', () => ({
  getDocumentAsync: async () => ({
    canceled: false,
    assets: ['original', 'alias', 'missing'].map((uri) => ({
      uri,
      name: uri + '.mp3',
    })),
  }),
}));
const a = 'track-1-0.mp3';
const b = 'track-1-1.mp3';
const main = 'playback.json';
beforeEach(() => {
  mockUnreadable.clear();
  mockDisk.clear();
  mockDisk.set(a, 'a');
  mockFail = false;
});
afterEach(() => jest.restoreAllMocks());

test('壊れた一覧を読み込み時に変更せず、次の保存で退避する', () => {
  mockDisk.set(main, '{');
  mockDisk.set('other.mp3', 'x');
  const data = restore();
  expect(data.order).toEqual([a]);
  expect(mockDisk.get(main)).toBe('{');
  save(data);
  expect(
    [...mockDisk].some(
      ([key, value]) => key.startsWith('playback-original-') && value === '{',
    ),
  ).toBe(true);
  expect(restore()).toEqual(data);
});
test('有効な曲名と位置を保ち、孤立したコピーを補い、失敗時は旧一覧を残す', () => {
  mockDisk.set(b, 'b');
  const raw = JSON.stringify({
    id: a,
    position: 9,
    tracks: [null, { id: a, title: 'A', artist: '' }],
    order: [a, a, 'x'],
    favorites: ['x', a],
  });
  mockDisk.set(main, raw);
  const data = restore();
  expect(data).toMatchObject({ position: 9, order: [a, b], favorites: [a] });
  expect(data.tracks[0].title).toBe('A');
  mockFail = true;
  expect(() => save(data)).toThrow();
  expect(mockDisk.get(main)).toBe(raw);
  mockDisk.delete(main);
  expect(restore()).toEqual(data);
});
test('ID衝突、別名重複、読込失敗と削除範囲', async () => {
  jest.spyOn(Date, 'now').mockReturnValue(1);
  mockDisk.set('original', 'new');
  mockDisk.set('alias', 'new');
  expect(await importMusic()).toMatchObject({
    added: [{ id: b }],
    duplicates: 1,
    failed: 1,
  });
  expect(() => removeCopy('../original')).toThrow();
  removeCopy(b);
  expect(mockDisk.has(b)).toBe(false);
  expect(mockDisk.get('original')).toBe('new');
  expect(mockDisk.get(a)).toBe('a');
});

test('同じ長さでも内容が違うコピーは取り込まない', async () => {
  mockDisk.set('original', 'new');
  mockFail = true;
  expect(await importMusic()).toMatchObject({ added: [], failed: 3 });
  expect([...mockDisk.keys()]).toEqual([a, 'original']);
});

test('既存の読取失敗後も別の既存曲と同じ取り込み内の重複を判定する', async () => {
  mockDisk.set(a, 'old');
  mockUnreadable.add(a);
  mockDisk.set(b, 'dup');
  mockDisk.set('original', 'dup');
  mockDisk.set('alias', 'new');
  mockDisk.set('missing', 'new');
  const result = await importMusic();
  expect(result).toMatchObject({
    added: [{ title: 'alias' }], duplicates: 2, failed: 0, unreadable: 1,
  });
  expect(mockDisk.get(a)).toBe('old');
  expect(mockDisk.get(b)).toBe('dup');
  expect(mockDisk.get(result.added[0].id)).toBe('new');
});

test('新規コピーの照合不能は失敗として原本と既存曲を残す', async () => {
  jest.spyOn(Date, 'now').mockReturnValue(1);
  mockDisk.set('original', 'new');
  mockUnreadable.add(b);
  expect(await importMusic()).toMatchObject({
    added: [], failed: 3, unreadable: 0,
  });
  expect(mockDisk.has(b)).toBe(false);
  expect(mockDisk.get('original')).toBe('new');
  expect(mockDisk.get(a)).toBe('a');
});

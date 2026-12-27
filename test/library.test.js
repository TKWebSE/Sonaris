import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fingerprint, formatSize, openLibrary } from '../src/library.js';

test('保護されていない接続では保存せず、同じ操作を画面内だけで行う', async () => {
  const library = await openLibrary();
  assert.equal(library.persistent, false);
  await library.add({ id: 'a', title: '曲' }, new Blob(['x']));
  await library.saveSheets('a', { tab: { text: 'e|--0--|' } });
  assert.equal((await library.tracks())[0].title, '曲');
  assert.equal((await library.sheets('a')).tab.text, 'e|--0--|');
  await library.remove('a');
  assert.deepEqual(await library.tracks(), []);
  assert.deepEqual(await library.sheets('a'), {});
  assert.equal(await library.audio('a'), undefined);
});

test('重複は名前ではなく中身で判定する', async () => {
  const id = async (name, text) => {
    const file = new File([text], name);
    return fingerprint(file, await file.arrayBuffer());
  };
  assert.equal(await id('a.mp3', 'x'), await id('b.mp3', 'x'));
  assert.notEqual(await id('a.mp3', 'x'), await id('a.mp3', 'y'));
});

test('容量の表示', () => {
  assert.equal(formatSize(0), '0 B');
  assert.equal(formatSize(5_760_000), '5.8 MB');
  assert.equal(formatSize(10e9), '10.0 GB');
  assert.equal(formatSize(2e12), '2000 GB');
});

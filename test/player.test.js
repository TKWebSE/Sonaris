import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from '../scripts/serve.js';

test('ブラウザ版で保存ファイルは公開しない', async (t) => {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const get = (path) =>
    fetch('http://127.0.0.1:' + server.address().port + path);
  assert.equal((await get('/mobile/assets/private.mp3')).status, 404);
  assert.equal((await get('/mobile/storage.ts')).status, 404);
  assert.equal((await get('/package.json')).status, 404);
  assert.equal((await get('/e2e/ui.mjs')).status, 404);
});

test('オフライン用に保存する部品はすべて配信できる', async (t) => {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port + '/';
  const worker = await (await fetch(base + 'sw.js')).text();
  const files = [...worker.matchAll(/^  '(\.\/[^']*)',$/gm)].map((m) => m[1]);
  assert.ok(files.includes('./src/main.js'));
  for (const file of files)
    assert.equal((await fetch(new URL(file, base))).status, 200, file);
  // main.js が読むファイルが一覧から漏れると、オフラインで開けなくなる。
  const main = await (await fetch(base + 'src/main.js')).text();
  for (const [, name] of main.matchAll(/from '\.\/([\w-]+\.js)'/g))
    assert.ok(files.includes('./src/' + name), name);
});

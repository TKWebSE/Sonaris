import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { ensurePlayer } from '../scripts/launch.js';

test('同じポートの新規起動・再利用・表示名だけが一致する別サービスを拒否', async t => {
  const other = http.createServer((req, res) => res.end('<title>Sonaris</title>'));
  await new Promise(done => other.listen(0, '127.0.0.1', done));
  const { port } = other.address();
  t.after(() => other.close());
  await assert.rejects(ensurePlayer(port), /別のサービス/);
  await new Promise(done => other.close(done));
  const first = await ensurePlayer(port);
  t.after(() => first.server.close());
  assert.equal((await ensurePlayer(port)).server, null);
});

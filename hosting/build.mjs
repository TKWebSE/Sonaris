import { readFile, writeFile, mkdir, rename, mkdtemp } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const base = fileURLToPath(new URL('.', import.meta.url));
const temp = await mkdtemp(join(base, '.build-'));
await mkdir(join(temp, 'src'));
for (const path of ['index.html', 'manifest.webmanifest', 'sonaris-64.png', 'sonaris-192.png',
  'sonaris-512.png', 'src/main.js', 'src/library.js', 'src/queue.js', 'src/sheets.js', 'src/estimate.js', 'src/player.css']) {
  let content = await readFile(join(base, '..', path));
  if (path === 'index.html') content = content.toString().replace('<head>', '<head><meta name="private-host" content="1">');
  await writeFile(join(temp, path), content);
}
// Private hosts must never serve a cached shell after access expires.
await writeFile(join(temp, 'sw.js'), "self.addEventListener('fetch', e => e.respondWith(fetch(e.request, {cache:'no-store'})));");
// Keep previous output separate. Never mix extra files into the new asset set.
try { await rename(join(base, 'dist'), temp + '-previous'); }
catch (error) { if (error.code !== 'ENOENT') throw error; }
await rename(temp, join(base, 'dist'));

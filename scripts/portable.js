import { readFileSync, writeFileSync } from 'node:fs';
const read = (path) => readFileSync(path, 'utf8');
const js = ['queue', 'library', 'sheets', 'estimate', 'main']
  .map((name) =>
    read(`src/${name}.js`)
      .replace(/^import [^;]*;$/gm, '')
      .replace(/^export /gm, ''),
  )
  .join('\n');
const html = read('index.html')
  .replace(/^.*<link rel="(manifest|apple-touch-icon)".*\n/gm, '')
  .replace(
    /<link rel="stylesheet"[^>]*>/,
    () => '<style>' + read('src/player.css') + '</style>',
  )
  .replace(
    /<script type="module"[^>]*><\/script>/,
    () => '<script type="module">' + js + '</script>',
  )
  .replaceAll('./sonaris-64.png', 'data:image/png;base64,' + readFileSync('sonaris-64.png').toString('base64'));
writeFileSync(process.argv[2] || 'Sonaris.html', html);

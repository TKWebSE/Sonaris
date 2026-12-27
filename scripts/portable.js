import { readFileSync, writeFileSync } from 'node:fs';
const read = (path) => readFileSync(path, 'utf8');
const js = ['queue', 'library', 'sheets', 'main']
  .map((name) =>
    read(`src/${name}.js`)
      .replace(/^import [^;]*;$/gm, '')
      .replace(/^export /gm, ''),
  )
  .join('\n');
const html = read('index.html')
  .replace(/^.*<link rel="(manifest|icon)".*\n/gm, '')
  .replace(
    /<link rel="stylesheet"[^>]*>/,
    () => '<style>' + read('src/player.css') + '</style>',
  )
  .replace(
    /<script type="module"[^>]*><\/script>/,
    () => '<script type="module">' + js + '</script>',
  );
writeFileSync(process.argv[2] || 'Spoootify.html', html);

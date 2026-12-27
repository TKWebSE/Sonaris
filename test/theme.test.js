import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// ネイティブ版（mobile/theme.ts）の色が、ブラウザ版の暗いガラス調と食い違わないようにする。
test('ネイティブ版の色はブラウザ版のトークンと同じ', () => {
  const css = readFileSync(new URL('../src/player.css', import.meta.url), 'utf8');
  const theme = readFileSync(new URL('../mobile/theme.ts', import.meta.url), 'utf8');
  for (const [native, web] of [
    ['bg', 'bg'],
    ['text', 'text'],
    ['muted', 'muted'],
    ['violet', 'violet'],
    ['cyan', 'cyan'],
    ['danger', 'danger'],
  ]) {
    const want = css.match(new RegExp(`--${web}:\\s*([^;]+);`))[1].trim();
    const have = theme.match(new RegExp(`\\b${native}: '([^']+)'`))[1];
    assert.equal(have, want, native);
  }
});

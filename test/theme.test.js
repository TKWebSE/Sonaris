import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// ネイティブ版（mobile/theme.ts）の色が、ブラウザ版の暗いガラス調と食い違わないようにする。
test('ネイティブ版の色は共通の基準色と同じ', () => {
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

test('Webの深緑テーマはネイティブの基準色とは別に指定する', () => {
  const css = readFileSync(new URL('../src/player.css', import.meta.url), 'utf8');
  const skin = css.match(/html:root\s*\{([^}]+)\}/)[1];
  assert.match(skin, /--bg:\s*#05120f;/i);
  assert.match(skin, /--text:\s*#e6fff5;/i);
  assert.match(skin, /--violet:\s*#34d399;/i);
});

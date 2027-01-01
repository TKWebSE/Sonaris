// 実際のブラウザで、取り込み・保存・再起動・オフライン・練習表示を確かめる。
// 音源はその場で作る無音の MP3、歌詞と譜面は自作の短文だけを使う。
// 使い方: node e2e/ui.mjs （playwright と Chromium が必要。画像は test-output/ に出る）
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createServer } from '../scripts/serve.js';

const { chromium } = createRequire(import.meta.url)('playwright');
mkdirSync('test-output', { recursive: true });

// MPEG-1 Layer III 128 kbps / 44.1 kHz の無音フレーム（1つ約 26 ms）
function silence(seconds, mark) {
  const frame = Buffer.alloc(417);
  frame.set([0xff, 0xfb, 0x90, 0x64]);
  const frames = Array.from({ length: Math.ceil(seconds * 38.28) }, () => frame);
  const tag = Buffer.concat([Buffer.from([0x54, 0x41, 0x47]), Buffer.alloc(125, mark)]);
  return Buffer.concat([...frames, tag]);
}
const song = (name, seconds, mark) => ({
  name: name + '.mp3',
  mimeType: 'audio/mpeg',
  buffer: silence(seconds, mark),
});
const sheet = (name, text) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(text) });

const server = createServer();
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const problems = [];

async function open(context, address = url) {
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror', (error) => problems.push(String(error)));
  page.on('request', (request) => {
    if (!/^(http:\/\/127\.0\.0\.1:|blob:|file:|data:)/.test(request.url()))
      problems.push('外部への通信 ' + request.url());
  });
  await page.goto(address);
  await page.waitForSelector('[data-ready]');
  assert.equal(await page.title(), 'Sonaris');
  assert.equal(await page.innerText('h1.logo'), 'Sonaris');
  assert.equal(await page.locator('.logo img').evaluate(async img => {
    await img.decode();
    return img.naturalWidth;
  }), 64);
  if (address.startsWith('file:'))
    assert.match(await page.getAttribute('link[rel=icon]', 'href'), /^data:image\/png;base64,/);
  return page;
}
const text = (page, id) => page.locator('#' + id).innerText();
const titles = (page) => page.locator('.track b').allInnerTexts();
const status = (page, value) =>
  page.waitForFunction((v) => document.getElementById('status').textContent === v, value);
const heading = (page, value) =>
  page.waitForFunction((v) => document.getElementById('title').textContent === v, value);
const noOverflow = async (page, name) =>
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    0,
    name + ' で横にはみ出している',
  );

async function check(name, run) {
  await run();
  console.log('ok - ' + name);
}

const songs = [song('朝の練習', 40, 1), song('Night Drive（自作）', 30, 2), song('<b>太字</b>', 20, 3)];
const desktop = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
let page = await open(desktop);

await check('空の状態と取り込み', async () => {
  assert.match(await text(page, 'list'), /まだ曲がありません/);
  await page.keyboard.press('9');
  assert.equal(await page.locator('audio').evaluate(a => a.currentTime), 0);
  await page.setInputFiles('#picker', [...songs, sheet('memo.txt', 'x')]);
  await status(page, '再生中');
  assert.deepEqual(await titles(page), ['朝の練習', 'Night Drive（自作）', '<b>太字</b>']);
  assert.equal(await text(page, 'notice'), '3曲を追加しました。1件はMP3ではありません。');
  assert.match(await text(page, 'usage'), /^3曲・1\.4 MB \/ 10 GB$/);
});

await check('背景を止めても音声要素と再生を維持する', async () => {
  const player = await page.locator('audio').elementHandle();
  const state = () => page.evaluate(() =>
    getComputedStyle(document.body, '::after').animationPlayState);
  assert.equal(await state(), 'running');
  const light = () => page.evaluate(() => getComputedStyle(document.body, '::after').transform);
  const before = await light();
  await page.waitForFunction(old => getComputedStyle(document.body, '::after').transform !== old, before);
  await page.press('#ambient', 'Enter');
  assert.equal(await state(), 'paused');
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  const stopped = await light();
  await page.waitForTimeout(200);
  assert.equal(await light(), stopped);
  await page.click('#ambient');
  assert.equal(await state(), 'running');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForSelector('#ambient:disabled');
  assert.equal(await page.isDisabled('#ambient'), true);
  assert.equal(await page.evaluate(() =>
    getComputedStyle(document.body, '::after').animationName), 'none');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.waitForSelector('#ambient:enabled');
  assert.ok(await player.evaluate(node => node === document.querySelector('audio') && !node.paused));
  await page.click('#ambient');
});

await check('名前が違っても同じ中身は重ねて保存しない', async () => {
  await page.setInputFiles('#picker', [{ ...songs[0], name: '別名.mp3' }]);
  await page.waitForFunction(() => /追加済み/.test(document.getElementById('notice').textContent));
  assert.equal((await titles(page)).length, 3);
  assert.equal(await text(page, 'title'), '朝の練習');
});

await check('数字キーとテンキーで現在曲をシークし入力操作を保護', async () => {
  const audio = page.locator('audio');
  const ratio = () => audio.evaluate(a => a.currentTime / a.duration);
  await page.click('#play');
  assert.ok(await audio.evaluate(a => a.paused));
  for (let digit = 0; digit <= 9; digit++) {
    await page.keyboard.press(String(digit));
    assert.ok(Math.abs(await ratio() - digit / 10) < 0.001);
  }
  // Num Lock 有効時のテンキーイベント
  await page.dispatchEvent('#play', 'keydown', { key: '5', code: 'Numpad5', location: 3 });
  assert.ok(Math.abs(await ratio() - 0.5) < 0.001);
  assert.ok(await audio.evaluate(a => a.paused));
  await page.hover('#seek');
  assert.match(await page.getAttribute('#seek', 'title'), /10〜90%/);
  await page.screenshot({ path: 'test-output/seek-pc.jpg', quality: 90, scale: 'css' });
  for (const flag of ['ctrlKey', 'altKey', 'metaKey', 'shiftKey', 'isComposing', 'repeat'])
    await page.dispatchEvent('#play', 'keydown', { key: '8', [flag]: true });
  await page.press('#search', '8');
  assert.equal(await page.inputValue('#search'), '8');
  await page.fill('#search', '');
  await page.click('#storage');
  await page.focus('dialog[open] button');
  await page.keyboard.press('8');
  await page.keyboard.press('Escape');
  await page.evaluate(() => {
    const editor = document.createElement('div');
    editor.contentEditable = 'true';
    document.body.append(editor);
    editor.dispatchEvent(new KeyboardEvent('keydown', { key: '8', bubbles: true }));
    editor.remove();
    const a = document.querySelector('audio');
    Object.defineProperty(a, 'duration', { value: NaN, configurable: true });
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '8', bubbles: true }));
    delete a.duration;
  });
  assert.ok(Math.abs(await ratio() - 0.5) < 0.001);
  await page.click('#play');
  await page.keyboard.press('2');
  assert.ok(await audio.evaluate(a => !a.paused && Math.abs(a.currentTime - a.duration * 0.2) < 1));
  assert.equal(await text(page, 'title'), '朝の練習');
  await page.keyboard.press('0');
});

const coverImage = async (type = 'image/png') => ({
  name: 'demo.' + type.split('/')[1], mimeType: type,
  buffer: Buffer.from(await page.evaluate(format => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const c = canvas.getContext('2d');
    c.fillStyle = '#163147';
    c.fillRect(0, 0, 256, 256);
    c.fillStyle = '#fcb666';
    c.beginPath();
    c.arc(128, 120, 76, 0, Math.PI * 2);
    c.fill();
    for (let i = 0; i < 6; i++) {
      c.fillStyle = i % 2 ? '#117978' : '#3fb5a2';
      c.fillRect(0, 150 + i * 18, 256, 18);
    }
    return canvas.toDataURL(format).split(',')[1];
  }, type), 'base64'),
});
const cover = () => page.locator('#art').evaluate(node => node.style.backgroundImage);
async function pickCover(touch) {
  const chooser = page.waitForEvent('filechooser');
  if (touch) await page.tap('#art');
  else await page.press('#art', 'Enter');
  await (await chooser).setFiles(await coverImage());
  await page.waitForSelector('#coverSave:enabled');
}

await check('ジャケットのプレビュー・保存・取消・不正画像の拒否', async () => {
  await pickCover(false);
  await page.screenshot({ path: 'test-output/cover-pc.jpg', quality: 90, scale: 'css' });
  await page.click('#coverSave');
  await page.waitForSelector('#coverDialog', { state: 'hidden' });
  const saved = await cover();
  assert.match(saved, /data:image\/jpeg/);
  await page.setInputFiles('#coverPicker', await coverImage('image/webp'));
  await page.waitForSelector('#coverSave:enabled');
  await page.keyboard.press('Escape');
  await page.click('#clearCover');
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name !== 'tracks') return put.apply(this, args);
      IDBObjectStore.prototype.put = put;
      this.transaction.abort();
    };
  });
  await page.click('#coverSave');
  await page.waitForSelector('#coverError:not(:empty)');
  await page.click('#coverCancel');
  assert.equal(await cover(), saved);
  for (const buffer of [Buffer.from('bad'), Buffer.alloc(5242881)]) {
    await page.setInputFiles('#coverPicker', { name: 'bad.png', mimeType: 'image/png', buffer });
    await page.waitForSelector('#coverError:not(:empty)');
    assert.ok(await page.isDisabled('#coverSave'));
    await page.click('#coverCancel');
  }
  assert.equal(await cover(), saved);
  assert.ok(await page.locator('audio').evaluate(a => !a.paused));
});

await check('再生モードのマウス表示・キーボード操作・解除', async () => {
  const tip = (id, state) => page.waitForFunction(([id, state]) => {
    const button = document.getElementById(id);
    const style = getComputedStyle(button, '::after');
    return state ? style.visibility === 'visible' && style.content.includes(state)
      && button.getAttribute('aria-label') === state : style.visibility === 'hidden';
  }, [id, state]);
  const player = await page.locator('audio').elementHandle();
  await page.hover('#shuffle');
  await tip('shuffle', 'シャッフル再生（オフ）');
  await page.click('#shuffle');
  await tip('shuffle', 'シャッフル再生（オン）');
  await page.keyboard.press('Escape');
  await tip('shuffle', null);
  await page.click('#shuffle');
  await page.mouse.move(0, 0);
  await page.press('#next', 'Tab');
  await tip('repeat', 'リピート再生（オフ）');
  await page.keyboard.press('Space');
  await tip('repeat', 'リピート再生（全曲）');
  await page.keyboard.press('Enter');
  await tip('repeat', 'リピート再生（1曲）');
  await page.screenshot({ path: 'test-output/modes-pc.jpg', quality: 90, scale: 'css' });
  await page.keyboard.press('Space');
  await tip('repeat', 'リピート再生（オフ）');
  await page.hover('#shuffle');
  await tip('shuffle', 'シャッフル再生（オフ）');
  await tip('repeat', null);
  await page.mouse.move(0, 0);
  await tip('shuffle', null);
  await page.keyboard.press('Shift+Tab');
  assert.ok(await player.evaluate(node => node === document.querySelector('audio') && !node.paused));
});

await check('曲送り・曲末・リピート', async () => {
  await page.click('#next');
  await heading(page, 'Night Drive（自作）');
  assert.equal(await cover(), '');
  await page.click('#next');
  await heading(page, '<b>太字</b>');
  await status(page, '再生中');
  const nearEnd = () =>
    page.evaluate(() => {
      const seek = document.getElementById('seek');
      seek.value = seek.max - 0.3;
      seek.dispatchEvent(new Event('input'));
    });
  await nearEnd();
  await status(page, '再生終了');
  await page.click('#repeat');
  await page.click('#play');
  await status(page, '再生中');
  await nearEnd();
  await heading(page, '朝の練習');
  await page.click('#repeat');
  assert.equal(await page.getAttribute('#repeat', 'aria-label'), 'リピート再生（1曲）');
  await status(page, '再生中');
  await nearEnd();
  await page.waitForFunction(() => document.getElementById('elapsed').textContent === '0:01');
  assert.equal(await text(page, 'title'), '朝の練習');
  await page.click('#repeat');
});

await check('検索とお気に入り', async () => {
  await page.click('[aria-label="Night Drive（自作）をお気に入り"]');
  assert.equal(await page.evaluate(() => localStorage.getItem('spoootify') !== null), true);
  assert.ok(await page.evaluate(async () =>
    (await indexedDB.databases()).some(db => db.name === 'spoootify' && db.version === 1)));
  const order = await titles(page);
  const checkFilters = async liked => {
    assert.equal(await page.getAttribute('#filterLiked', 'aria-pressed'), String(liked));
    assert.equal(await page.getAttribute('#filterAll', 'aria-pressed'), String(!liked));
    assert.equal(await page.locator('.chips [aria-pressed=true]').evaluate(
      node => getComputedStyle(node).textDecorationLine), 'underline');
  };
  await page.click('#filterLiked');
  await checkFilters(true);
  assert.deepEqual(await titles(page), ['Night Drive（自作）']);
  await page.screenshot({ path: 'test-output/favorites-pc.jpg', quality: 90, scale: 'css' });
  await page.click('#filterLiked');
  await checkFilters(false);
  assert.deepEqual(await titles(page), order);
  assert.equal(await page.getAttribute('[aria-label="Night Drive（自作）をお気に入り"]', 'aria-pressed'), 'true');
  await page.fill('#search', '練習');
  assert.deepEqual(await titles(page), ['朝の練習']);
  assert.equal(await text(page, 'searchSummary'), '検索中「練習」 · 1曲');
  await page.screenshot({ path: 'test-output/search-pc.jpg', quality: 90, scale: 'css' });
  await page.click('#filterLiked');
  assert.match(await text(page, 'list'), /該当する曲がありません/);
  await page.press('#filterLiked', 'Space');
  await checkFilters(false);
  assert.equal(await page.inputValue('#search'), '練習');
  assert.deepEqual(await titles(page), ['朝の練習']);
  await page.press('#filterLiked', 'Enter');
  await checkFilters(true);
  await page.press('#clearSearch', 'Enter');
  assert.deepEqual(await titles(page), ['Night Drive（自作）']);
  assert.ok(await page.locator('#search').evaluate(node => node === document.activeElement));
  await page.fill('#search', '該当なし');
  await page.click('#filterAll');
  assert.equal(await text(page, 'searchSummary'), '検索中「該当なし」 · 0曲');
  await page.press('#search', 'Escape');
  assert.equal((await titles(page)).length, 3);
  assert.equal(await text(page, 'title'), '朝の練習');
});

async function register(name, file) {
  await page.click(`[role=tab]:has-text("${name}")`);
  await page.click('.empty button:has-text("入力する")');
  await page.setInputFiles('#sheetPicker', file);
  await page.waitForFunction(() => document.getElementById('text').value);
  await page.click('#save');
  await page.waitForFunction(() => !document.getElementById('editor').open);
}

await check('LRC は再生に合わせて進み、行から移動できる', async () => {
  await register(
    '歌詞',
    sheet(
      'asa.lrc',
      '[00:00.00]窓をあけて 息をすう\n[00:04.00]ゆっくり数える 1と2と\n[00:08.00]<img src=x onerror=alert(1)>\n[00:12.00]指をほぐして もういちど\n[00:16.00]\n[00:20.00]音をならして 朝がくる\n[00:24.00]おわりの一行',
    ),
  );
  assert.equal(await page.locator('#sheet img').count(), 0);
  await page.click('#sheet button:has-text("指をほぐして")');
  await page.waitForFunction(
    () => document.querySelector('#sheet [aria-current]')?.textContent === '指をほぐして もういちど',
  );
  await page.waitForFunction(() => document.getElementById('elapsed').textContent === '0:16');
  assert.equal(await page.innerText('#sheet [aria-current]'), '♪');
});

await check('速さを変えても曲を移ると引き継ぐ', async () => {
  const rate = page.getByRole('combobox', { name: '再生の速さ' });
  await rate.press('ArrowDown');
  assert.equal(await rate.inputValue(), '1.25');
  assert.ok(await rate.evaluate(node => node.matches(':focus-visible')));
  await page.locator('.tools').screenshot({ path: 'test-output/rate-pc.jpg', quality: 95 });
  await rate.press('End');
  assert.equal(await rate.inputValue(), '1.5');
  await rate.press('Home');
  assert.equal(await rate.inputValue(), '0.5');
  await page.click('#next');
  await heading(page, 'Night Drive（自作）');
  assert.equal(await page.evaluate(() => document.querySelector('audio').playbackRate), 0.5);
  await page.selectOption('#rate', '1');
  await page.click('#prev');
  await heading(page, '朝の練習');
});

const TAB = 'e|--0--1--3--1--0-----------------|--0--1--3--1--0-----------------|--0--1--3--1--0--|\nB|-----------------3--1--0--------|-----------------3--1--0--------|-----------------|\nG|--------------------------2--0--|--------------------------2--0--|-----------------|\n';
await check('コードは歌詞の上、TAB 譜は桁を保って横にスクロール', async () => {
  await register('コード', sheet('asa.cho', '{key: C}\n[C]窓をあけて [G]息をすう\n[Am]ゆっくり数える [F]1と2と\n\n[Verse]\nC      G\nla la  la la'));
  const place = await page.locator('.chordline').first().evaluate((line) => {
    const [chord, word] = [...line.firstChild.children].map((node) => node.getBoundingClientRect());
    return { above: chord.bottom <= word.top + 1, left: Math.abs(chord.left - word.left) < 1 };
  });
  assert.deepEqual(place, { above: true, left: true });
  assert.equal(await page.locator('.verbatim').count(), 4);
  await register('TAB譜', sheet('asa.tab', TAB));
  assert.equal(await page.locator('#sheet pre').evaluate((node) => node.textContent), TAB);
  const width = () => page.locator('#sheet pre').evaluate((node) => node.offsetWidth);
  const before = await width();
  await page.mouse.move(0, 0);
  await page.screenshot({ path: 'test-output/desktop.png' });
  await page.click('#larger');
  assert.ok((await width()) > before);
  assert.ok(await page.locator('#sheet').evaluate((box) => box.scrollWidth > box.clientWidth));
});

await check('曲一覧の幅を変更・開閉しても譜面と再生を維持', async () => {
  const bar = page.getByRole('separator', { name: '曲一覧の幅' });
  const width = () => page.locator('.library').evaluate(node => node.offsetWidth);
  const initial = await width();
  const player = await page.locator('audio').elementHandle();
  const { x, y } = await bar.boundingBox();
  await page.mouse.move(x + 8, y + 100);
  await page.mouse.down();
  await page.mouse.move(100, y + 100);
  await page.mouse.up();
  assert.equal(await width(), 320);
  await bar.press('ArrowRight');
  assert.equal(await width(), 336);
  await page.screenshot({ path: 'test-output/panels-pc.jpg', quality: 90, scale: 'css' });
  await bar.press('Enter');
  assert.equal(await width(), 0);
  await page.click('#fold');
  assert.equal(await width(), 336);
  await bar.press('End');
  assert.equal(await page.locator('.stage').evaluate(node => node.offsetWidth), 420);
  await page.setViewportSize({ width: 900, height: 800 });
  await page.waitForFunction(() => document.getElementById("splitter").getAttribute("aria-valuemax") === "416");
  await noOverflow(page, 'PC最小幅');
  assert.equal(await page.locator('.stage').evaluate(node => node.offsetWidth), 420);
  await page.setViewportSize({ width: 899, height: 800 });
  assert.ok(await bar.isHidden());
  await page.setViewportSize({ width: 1280, height: 800 });
  await bar.press('Home');
  assert.equal(await width(), 320);
  assert.equal(await page.locator('#resetWidth').count(), 0);
  await bar.dblclick();
  assert.equal(await width(), initial);
  await bar.press('ArrowLeft');
  assert.equal(await width(), initial - 16);
  assert.equal(await page.locator('#sheet pre').textContent(), TAB);
  assert.ok(await player.evaluate(node => node === document.querySelector('audio') && !node.paused));
});

await check('編集・上限・読めないファイル', async () => {
  await page.click('#edit');
  await page.setInputFiles('#sheetPicker', { name: 'x.tab', mimeType: '', buffer: silence(1, 1) });
  await page.waitForFunction(() => /テキスト/.test(document.getElementById('editorError').textContent));
  assert.equal(await page.inputValue('#text'), TAB);
  await page.setInputFiles('#sheetPicker', sheet('big.tab', 'x'.repeat(600_000)));
  await page.waitForFunction(() => /512 KB/.test(document.getElementById('editorError').textContent));
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#sheet pre').evaluate((node) => node.textContent), TAB);
});

await check('再起動しても曲・お気に入り・位置・譜面が残り、勝手に再生しない', async () => {
  await page.click('[role=tab]:has-text("歌詞")');
  await page.click('#sheet button:has-text("音をならして")');
  await page.waitForFunction(() => document.getElementById('elapsed').textContent === '0:21');
  await page.click('#play');
  await page.close();
  page = await open(desktop);
  await page.waitForFunction(() => document.getElementById('elapsed').textContent === '0:21');
  assert.ok(await cover());
  await page.click('#clearCover');
  await page.click('#coverSave');
  await page.waitForSelector('#coverDialog', { state: 'hidden' });
  assert.equal(await cover(), '');
  assert.equal(await page.locator('.library').evaluate(node => node.offsetWidth), 537);
  await page.locator('#splitter').dblclick();
  assert.equal(await page.evaluate(() => localStorage.getItem('sonaris.libraryWidth')), null);
  assert.equal(await page.getAttribute('#ambient', 'aria-pressed'), 'false');
  assert.equal(await text(page, 'title'), '朝の練習');
  assert.equal(await page.evaluate(() => document.querySelector('audio').paused), true);
  assert.equal(await page.innerText('#sheet [aria-current]'), '音をならして 朝がくる');
  assert.equal(
    await page.getAttribute('[aria-label="Night Drive（自作）をお気に入り"]', 'aria-pressed'),
    'true',
  );
});

await check('容量の上限を超える曲は追加せず、既存の曲も消さない', async () => {
  await page.click('#storage');
  assert.equal(await text(page, 'songs'), '3曲');
  await page.fill('#limit', '0');
  await page.keyboard.press('Tab');
  assert.equal(await page.inputValue('#limit'), '10');
  await page.screenshot({ path: 'test-output/capacity.png' });
  await page.keyboard.press('Escape');
  const big = await page.evaluate(async () => {
    const picker = document.getElementById('picker');
    const file = new File(['x'], '大きい曲.mp3');
    Object.defineProperty(file, 'size', { value: 11e9 });
    Object.defineProperty(picker, 'files', { configurable: true, value: [file] });
    await picker.onchange();
    delete picker.files;
    return document.getElementById('notice').textContent;
  });
  assert.match(big, /容量が足りず/);
  assert.equal((await titles(page)).length, 3);
});

await check('サーバーを止めても開いて再生できる', async () => {
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.close();
  await new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  });
  page = await open(desktop);
  assert.equal((await titles(page)).length, 3);
  await page.click('#play');
  await status(page, '再生中');
});

await check('削除は選んだ曲だけ。やめることもできる', async () => {
  await page.click('[aria-label="朝の練習を削除"]');
  await page.click('#remove button:has-text("やめる")');
  assert.equal((await titles(page)).length, 3);
  await page.click('[aria-label="朝の練習を削除"]');
  await page.click('#removeNow');
  await page.waitForFunction(() => document.querySelectorAll('.track').length === 2);
  assert.equal(await text(page, 'title'), '好きな曲を聴こう');
  await page.reload();
  await page.waitForSelector('[data-ready]');
  assert.deepEqual(await titles(page), ['Night Drive（自作）', '<b>太字</b>']);
});
await desktop.close();
await check("本人限定ホストの模擬認証・端末別保存・背景の実描画", async () => {
  const { checkHosted } = await import("../hosting/browser.mjs");
  await checkHosted(browser, songs);
});

const portable = path.join(mkdtempSync(path.join(tmpdir(), 'spoootify-')), 'Sonaris.html');
execFileSync(process.execPath, ['scripts/portable.js', portable]);
await check('1ファイル版もそのまま開ける', async () => {
  const context = await browser.newContext();
  page = await open(context, pathToFileURL(portable).href);
  await page.setInputFiles('#picker', songs);
  await status(page, '再生中');
  await context.close();
});

for (const [name, width, height] of [
  ['phone', 390, 844],
  ['small', 320, 568],
]) {
  await check(`スマホ幅 ${width}px`, async () => {
    const context = await browser.newContext({
      viewport: { width, height },
      deviceScaleFactor: 2,
      hasTouch: true,
      isMobile: true,
      reducedMotion: 'reduce',
    });
    page = await open(context, pathToFileURL(portable).href);
    await page.setInputFiles('#picker', songs);
    await status(page, '再生中');
    assert.equal(await page.isDisabled('#ambient'), true);
    for (const id of ['shuffle', 'repeat']) {
      await page.tap('#' + id);
      assert.equal(await page.getAttribute('#' + id, 'aria-pressed'), 'true');
      assert.equal(await page.locator('#' + id).evaluate(node => getComputedStyle(node, '::after').visibility), 'hidden');
    }
    assert.ok(await page.locator('audio').evaluate(node => !node.paused));
    if (name === 'phone')
      await page.screenshot({ path: 'test-output/modes-phone.jpg', quality: 90, scale: 'css' });
    await page.tap('[aria-label="朝の練習をお気に入り"]');
    await page.waitForSelector('[aria-label="朝の練習をお気に入り"][aria-pressed=true]');
    await page.tap('#filterLiked');
    assert.deepEqual(await titles(page), ['朝の練習']);
    if (name === 'phone')
      await page.screenshot({ path: 'test-output/favorites-phone.jpg', quality: 90, scale: 'css' });
    await page.tap('#filterLiked');
    assert.equal((await titles(page)).length, 3);
    await page.fill('#search', '夕暮れ');
    await noOverflow(page, '検索');
    if (name === 'phone')
      await page.screenshot({ path: 'test-output/search-phone.jpg', quality: 90, scale: 'css' });
    await page.click('#list .empty button');
    assert.equal((await titles(page)).length, 3);
    await noOverflow(page, 'ライブラリ');
    if (name === 'phone') {
      await page.tap('#play');
      await page.keyboard.press('5');
      assert.ok(await page.locator('audio').evaluate(a => a.paused && Math.abs(a.currentTime / a.duration - 0.5) < 0.001));
      await page.screenshot({ path: 'test-output/seek-phone.jpg', quality: 90, scale: 'css' });
      await page.keyboard.press('0');
      await page.tap('#play');
    }
    await page.screenshot({ path: `test-output/${name}-library.png` });
    await page.click('#mini');
    await pickCover(true);
    await page.tap('#coverSave');
    await page.waitForSelector('#coverDialog', { state: 'hidden' });
    assert.ok(await cover());
    await noOverflow(page, 'ジャケット');
    if (name === 'phone')
      await page.screenshot({ path: 'test-output/cover-phone.jpg', quality: 90, scale: 'css' });
    await register('歌詞', sheet('asa.lrc', '[00:00.00]窓をあけて 息をすう\n[00:04.00]ゆっくり数える 1と2と\n[00:08.00]指をほぐして もういちど\n[00:12.00]音をならして 朝がくる\n[00:16.00]おわりの一行'));
    await page.click('#sheet button:has-text("指をほぐして")');
    await page.selectOption('#rate', '0.75');
    assert.equal(await page.inputValue('#rate'), '0.75');
    await noOverflow(page, '歌詞');
    if (name === 'phone')
      await page.screenshot({ path: 'test-output/rate-phone.jpg', quality: 90, scale: 'css' });
    await page.selectOption('#rate', '1');
    await page.screenshot({ path: `test-output/${name}-lyrics.png` });
    await register('TAB譜', sheet('asa.tab', TAB));
    await noOverflow(page, 'TAB 譜');
    assert.ok(await page.locator('#splitter').isHidden());
    if (name === 'phone')
      await page.screenshot({ path: 'test-output/panels-phone.jpg', quality: 90, scale: 'css' });
    await page.screenshot({ path: `test-output/${name}-tab.png` });
    // 指で押す部品は 40px 以上、下部の操作に隠れない
    const small = await page.evaluate(() =>
      [...document.querySelectorAll('button')]
        .filter((node) => node.offsetWidth && !node.closest('.sheet'))
        .filter((node) => node.offsetWidth < 40 || node.offsetHeight < 40)
        .map((node) => node.id || node.textContent),
    );
    assert.deepEqual(small, []);
    const cut = await page.evaluate(() =>
      [...document.querySelectorAll('.views button, .tools > *, .tabs button')]
        .filter((node) => node.id !== 'source' && node.scrollWidth > node.clientWidth + 1)
        .map((node) => node.textContent),
    );
    assert.deepEqual(cut, [], '文字がボタンからはみ出している');
    await page.evaluate(() => scrollTo(0, 1e6));
    const gap = await page.evaluate(
      () =>
        document.querySelector('.dock').getBoundingClientRect().top -
        document.getElementById('sheet').getBoundingClientRect().bottom,
    );
    assert.ok(gap >= 0, `譜面が ${-gap}px 隠れている`);
    await context.close();
  });
}

await browser.close();
assert.deepEqual(problems, []);
console.log('すべて合格');

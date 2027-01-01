import { clock, shuffled, target } from './queue.js';
import { fingerprint, formatSize, openLibrary } from './library.js';
import { decodeText, lineAt, parseChords, parseLyrics } from './sheets.js';

import { estimateLines, estimateTab } from './estimate.js';

const GB = 1e9;
const SETTINGS = 'spoootify';
const REPEAT = { off: 'リピート再生（オフ）', all: 'リピート再生（全曲）', one: 'リピート再生（1曲）' };
const MODES = {
  lyrics: {
    name: '歌詞',
    files: '.txt,.lrc,text/plain',
    hint: 'TXT か LRC を登録できます。LRC の時刻があれば、再生に合わせて行が進みます。',
    example: '[00:12.50]歌詞の1行目\n[00:16.00]歌詞の2行目',
  },
  chords: {
    name: 'コード',
    files: '.txt,.cho,.crd,.chopro,.chordpro,.pro,text/plain',
    hint: 'ChordPro か、コードを上の行に書いたテキストを登録できます。',
    example: '[C]歌詞の上に [G]コードが並びます',
  },
  tab: {
    name: 'TAB譜',
    files: '.txt,.tab,text/plain',
    hint: '等幅のテキストの TAB 譜を登録できます。弦とフレットの位置はそのまま表示します。',
    example: 'e|--0--1--3--|\nB|--1--1--0--|',
  },
};

const ICONS = {
  play: '<path d="M8 5.5v13l11-6.5z" fill="currentColor"/>',
  pause:
    '<path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor" stroke="none"/>',
  previous: '<path d="M18.5 6v12L9 12z" fill="currentColor"/><path d="M6 6v12"/>',
  next: '<path d="M5.5 6v12l9.5-6z" fill="currentColor"/><path d="M18 6v12"/>',
  shuffle: '<path d="M3 7h3.5l10 10H21M3 17h3.5l3-3M14 9.500 16.500 7H21M18 4l3 3-3 3M18 14l3 3-3 3"/>',
  repeat: '<path d="M4 11V9a2 2 0 0 1 2-2h13M16 4l3 3-3 3M20 13v2a2 2 0 0 1-2 2H5M8 20l-3-3 3-3"/>',
  heart:
    '<path d="M12 20S4 15.200 4 9.500A4.300 4.300 0 0 1 12 7.200 4.300 4.300 0 0 1 20 9.500C20 15.200 12 20 12 20z"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6.500 7l1 13h9l1-13M10 11v5M14 11v5"/>',
  add: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="11" cy="11" r="6.500"/><path d="m16 16 4.500 4.500"/>',
  volume: '<path d="M4 9.500v5h3.500L12 18V6L7.500 9.500zM15.500 9a4 4 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11"/>',
  music: '<path d="M9 18V6l10-2v12"/><circle cx="6.500" cy="18" r="2.500"/><circle cx="16.500" cy="16" r="2.500"/>',
  notes: '<path d="M5 6h14M5 11h14M5 16h8"/>',
};
const icon = (name) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
const addButton = (label = 'MP3を追加') =>
  `<button type="button" class="primary" data-add>${icon('add')}<span>${label}</span></button>`;

// ここには固定の文字だけを書く。曲名や歌詞は必ず textContent で入れる。
const app = document.querySelector('#app');
app.className = 'app';
app.dataset.view = 'library';
app.innerHTML = `
<header class="top">
  <h1 class="logo"><img src="./sonaris-64.png" width="32" height="32" alt="">Sonaris</h1>
  <button type="button" id="ambient" aria-label="背景の動き" aria-pressed="false"></button>
  <button type="button" id="fold" aria-controls="library">一覧を閉じる</button>
  ${addButton()}
</header>
<main>
  <section id="library" class="library glass" aria-label="ライブラリ">
    <div class="bar">
      <div class="chips" role="group" aria-label="表示する曲">
        <button type="button" id="filterAll" aria-pressed="true">すべて</button>
        <button type="button" id="filterLiked" aria-pressed="false">お気に入り</button>
      </div>
      <button type="button" id="storage" class="storage" aria-haspopup="dialog">
        <span id="usage"></span><meter id="meter" min="0" max="1" value="0" aria-hidden="true"></meter>
      </button>
    </div>
    <p id="notice" class="notice" role="status"></p>
    <div class="search" role="search">
      ${icon('search')}
      <input type="search" id="search" placeholder="曲を検索" aria-label="曲を検索" aria-controls="list">
      <button id="clearSearch" type="button" aria-label="検索をクリア" hidden>×</button>
    </div>
    <div id="searchSummary" role="status"></div>
    <ul id="list"></ul>
  </section>
  <div id="splitter" role="separator" tabindex="0" aria-orientation="vertical"
    aria-controls="library" aria-label="曲一覧の幅" title="ドラッグ・左右キーで幅を変更、Enterで開閉、ダブルクリックで初期幅"></div>
  <section class="stage glass" aria-label="再生中の曲">
    <div class="now">
      <button type="button" class="art" id="art" aria-label="ジャケット画像を選択" title="ジャケット画像を選択" disabled></button>
      <div class="names"><p id="status" aria-live="polite">曲を選んでください</p><h2 id="title">好きな曲を聴こう</h2><p id="note">この端末のMP3だけを再生します</p>
        <button type="button" id="clearCover" hidden>画像を外す</button></div>
    </div>
    <div class="tabs" role="tablist" aria-label="練習用の表示">
      ${Object.entries(MODES)
        .map(
          ([key, mode]) =>
            `<button type="button" role="tab" id="tab-${key}" data-mode="${key}" aria-controls="sheet">${mode.name}</button>`,
        )
        .join('')}
    </div>
    <div class="tools">
      <span id="source"></span>
      <select id="rate" aria-label="再生の速さ"><option value="0.5">0.5×</option><option value="0.75">0.75×</option><option value="1" selected>1×</option><option value="1.25">1.25×</option><option value="1.5">1.5×</option></select>
      <button type="button" id="smaller" aria-label="文字を小さく">A−</button>
      <button type="button" id="larger" aria-label="文字を大きく">A＋</button>
      <button type="button" id="edit">編集</button>
    </div>
    <div id="sheet" role="tabpanel" tabindex="0"></div>
  </section>
</main>
<footer class="dock glass" aria-label="プレイヤー">
  <div class="seek"><time id="elapsed">0:00</time><input type="range" id="seek" min="0" max="0" step="0.1" value="0" aria-label="再生位置" title="数字キー・テンキーで移動（0で先頭、1〜9で10〜90%）" disabled><time id="duration">0:00</time></div>
  <button type="button" class="mini" id="mini" aria-label="再生中の曲と譜面を開く"><span class="art" id="miniArt" aria-hidden="true"></span><span id="miniTitle">曲が選ばれていません</span></button>
  <div class="controls">
    <button type="button" id="shuffle" class="round" aria-label="シャッフル再生（オフ）" aria-pressed="false">${icon('shuffle')}</button>
    <button type="button" id="prev" class="round" aria-label="前の曲">${icon('previous')}</button>
    <button type="button" id="play" class="round play" aria-label="再生">${icon('play')}</button>
    <button type="button" id="next" class="round" aria-label="次の曲">${icon('next')}</button>
    <button type="button" id="repeat" class="round" aria-label="${REPEAT.off}" aria-pressed="false">${icon('repeat')}<b></b></button>
  </div>
  <div class="extra">
    <label class="volume">${icon('volume')}<input type="range" id="volume" min="0" max="1" step="0.01" value="1" aria-label="音量"></label>
  </div>
</footer>
<nav class="views" aria-label="画面の切り替え">
  <button type="button" data-view="library" aria-current="page">${icon('music')}<span>ライブラリ</span></button>
  ${addButton('追加')}
  <button type="button" data-view="stage">${icon('notes')}<span>再生・譜面</span></button>
</nav>
<input id="picker" hidden multiple type="file" accept=".mp3,audio/mpeg">
<input id="sheetPicker" hidden type="file">
<audio preload="metadata"></audio>
<input id="coverPicker" hidden type="file" accept="image/png,image/jpeg,image/webp">
<dialog id="coverDialog" class="glass" aria-labelledby="coverTitle">
  <h2 id="coverTitle"></h2><p id="coverSong"></p>
  <img id="coverPreview" alt="ジャケットのプレビュー" hidden>
  <p id="coverHint"></p><p id="coverError" role="alert"></p>
  <div class="actions"><button id="coverCancel">やめる</button><button class="primary" id="coverSave">保存</button></div>
</dialog>
<dialog id="editor" class="glass" aria-labelledby="editorTitle"><form method="dialog">
  <h2 id="editorTitle"></h2><p id="editorHint"></p>
  <div id="estimateBox" hidden>
    <p>本人所有・解析許可のある曲のみ。現在位置から最大30秒を端末内で解析します。推定は不正確な場合があります。</p>
    <label id="tuningBox" hidden>単音用・運指は候補です
      <select id="tuning" aria-label="チューニング"><option value="standard">標準</option><option value="drop">Drop D</option></select>
    </label>
    <button type="button" id="estimate">コード候補を推定</button>
    <button type="button" id="estimateFile">分離済みWAVから</button>
    <input type="file" id="partPicker" accept=".wav" hidden>
    <pre id="suggestions" aria-live="polite"></pre>
    <button type="button" id="appendEstimate" hidden>本文の末尾に追加</button>
  </div>
  <textarea id="text" rows="12" spellcheck="false" aria-label="本文"></textarea>
  <p class="notice" id="editorError" role="alert"></p>
  <div class="actions"><button type="button" id="detach" class="danger">登録を解除</button><button type="button" id="fromFile">ファイルから</button><button value="cancel">やめる</button><button type="button" id="save" class="primary">保存</button></div>
</form></dialog>
<dialog id="remove" class="glass" aria-labelledby="removeTitle"><form method="dialog">
  <h2 id="removeTitle">この曲を削除しますか</h2><p id="removeText"></p>
  <div class="actions"><button value="cancel">やめる</button><button type="button" id="removeNow" class="danger">削除</button></div>
</form></dialog>
<dialog id="capacity" class="glass" aria-labelledby="capacityTitle"><form method="dialog">
  <h2 id="capacityTitle">端末の保存</h2>
  <dl><dt>曲数</dt><dd id="songs"></dd><dt>音源の容量</dt><dd id="used"></dd><dt>ブラウザが使える残り</dt><dd id="free"></dd><dt>自動削除からの保護</dt><dd id="kept"></dd></dl>
  <label>目安の上限 <input type="number" id="limit" min="1" max="500" step="1" inputmode="numeric"> GB</label>
  <p id="capacityNote"></p>
  <div class="actions"><button value="cancel" class="primary">閉じる</button></div>
</form></dialog>`;

if (document.querySelector('meta[name="private-host"]')) {
  const hint = document.createElement('p');
  hint.className = 'notice';
  hint.textContent = 'この端末・このアドレス専用の一覧です。PCの曲は同期されません。端末内のMP3を選んでください。';
  document.querySelector('.library').prepend(hint);
}

const el = (id) => document.getElementById(id);
const audio = app.querySelector('audio');
const all = (selector) => [...app.querySelectorAll(selector)];

let library;
let tracks = [];
let order = [];
let currentId = null;
let sheets = {};
let mode = 'lyrics';
let lines = null; // 時刻付き歌詞を表示しているときだけ { lines, nodes, active }
let loading = 0; // 曲を続けて選んだとき、古い読み込みの結果を捨てる番号
let resumeAt = 0;
let upcoming = null; // 次の曲の音源。画面を消していても曲送りを途切れさせない
let handsOff = 0;
let settings = {
  id: null,
  time: 0,
  ambient: true,
  random: false,
  repeat: 'off',
  liked: false,
  limit: 10,
  zoom: 1,
  volume: 1,
  mode: 'lyrics',
};

const current = () => tracks.find((track) => track.id === currentId);
const total = () => tracks.reduce((sum, track) => sum + track.size, 0);
const hue = (id) =>
  [...id].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 360, 7);

function restoreSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS));
    for (const key of Object.keys(settings))
      if (key === 'id' ? typeof saved?.id === 'string' : typeof saved?.[key] === typeof settings[key])
        settings[key] = saved[key];
  } catch {}
  if (!(settings.repeat in REPEAT)) settings.repeat = 'off';
  if (!(settings.mode in MODES)) settings.mode = 'lyrics';
  settings.zoom = Math.min(2, Math.max(0.7, settings.zoom));
  settings.volume = Math.min(1, Math.max(0, settings.volume));
  settings.limit = Math.min(500, Math.max(1, settings.limit));
}

function saveSettings() {
  // 読み込みが終わる前に閉じても、前回の再生位置を 0 で上書きしない。
  const time = resumeAt || audio.currentTime || 0;
  Object.assign(settings, { id: currentId, time });
  try {
    localStorage.setItem(SETTINGS, JSON.stringify(settings));
  } catch {}
}

const say = (text) => (el('status').textContent = text);
const notify = (text) => (el('notice').textContent = text);

// ---- 一覧 ----

function visibleTracks() {
  const words = el('search').value.trim().toLowerCase();
  return tracks.filter(
    (track) =>
      (!settings.liked || track.liked) &&
      track.title.toLowerCase().includes(words),
  );
}

function rowButton(name, label, action) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'round';
  button.innerHTML = icon(name);
  button.setAttribute('aria-label', label);
  button.onclick = action;
  return button;
}

function drawList() {
  const rows = visibleTracks().map((track) => {
    const row = document.createElement('li');
    const song = document.createElement('button');
    const art = document.createElement('span');
    const names = document.createElement('span');
    const title = document.createElement('b');
    const detail = document.createElement('small');
    row.className = 'track';
    row.dataset.id = track.id;
    song.type = 'button';
    song.className = 'song';
    if (track.id === currentId) song.setAttribute('aria-current', 'true');
    art.className = 'art';
    paintCover(art, track.cover);
    art.style.setProperty('--hue', hue(track.id));
    art.setAttribute('aria-hidden', 'true');
    title.textContent = track.title;
    detail.textContent = formatSize(track.size);
    names.append(title, detail);
    song.append(art, names);
    song.onclick = () => choose(track.id);
    const like = rowButton('heart', track.title + 'をお気に入り', () => toggleLike(track.id));
    like.setAttribute('aria-pressed', String(Boolean(track.liked)));
    row.append(
      song,
      like,
      rowButton('trash', track.title + 'を削除', () => askRemove(track)),
    );
    return row;
  });
  const query = el('search').value.trim();
  el('clearSearch').hidden = !el('search').value;
  el('searchSummary').textContent = query
    ? `検索中「${query}」 · ${rows.length}曲`
    : '';
  if (!rows.length) {
    const empty = document.createElement('li');
    empty.className = 'empty';
    empty.textContent = !tracks.length
      ? 'まだ曲がありません。「追加」から、自分のMP3をまとめて選べます。'
      : settings.liked && !el('search').value.trim()
        ? 'お気に入りはまだありません。曲の♡を押すと、ここに並びます。'
        : '該当する曲がありません。';
    if (tracks.length && query) {
      const reset = document.createElement('button');
      reset.type = 'button';
      reset.textContent = '検索を解除';
      reset.onclick = clearSearch;
      empty.append(reset);
    }
    rows.push(empty);
  }
  el('list').replaceChildren(...rows);
  el('filterAll').setAttribute('aria-pressed', String(!settings.liked));
  el('filterLiked').setAttribute('aria-pressed', String(settings.liked));
  const used = total();
  el('usage').textContent = `${tracks.length}曲・${formatSize(used)} / ${settings.limit} GB`;
  el('meter').value = Math.min(1, used / (settings.limit * GB));
}

async function toggleLike(id) {
  const track = tracks.find((item) => item.id === id);
  let changed;
  try {
    changed = await library.update(id, { liked: !track.liked });
  } catch {
    return notify('お気に入りを保存できませんでした。');
  }
  tracks = tracks.map((item) => (item.id === id ? changed : item));
  const place = rowOf(id)?.querySelector('[aria-pressed]') === document.activeElement;
  drawList();
  if (place) rowOf(id)?.querySelector('[aria-pressed]').focus();
}

const rowOf = (id) => all('.track').find((row) => row.dataset.id === id);

// ---- 取り込みと削除 ----

async function addFiles(files) {
  const added = [];
  const skipped = { same: 0, bad: 0, full: 0, failed: 0 };
  notify('追加しています…');
  for (const file of files) {
    if (!/\.mp3$/i.test(file.name) || !file.size) {
      skipped.bad++;
      continue;
    }
    if (total() + file.size > settings.limit * GB) {
      skipped.full++;
      continue;
    }
    try {
      const buffer = await file.arrayBuffer();
      const id = await fingerprint(file, buffer);
      if (tracks.some((track) => track.id === id)) {
        skipped.same++;
        continue;
      }
      const track = {
        id,
        title: file.name.slice(0, -4),
        size: file.size,
        added: Date.now() + added.length / 1000,
        liked: false,
      };
      await library.add(track, new Blob([buffer], { type: 'audio/mpeg' }));
      tracks.push(track);
      order.push(id);
      added.push(id);
    } catch (error) {
      if (error?.name === 'ConstraintError') skipped.same++;
      else if (error?.name === 'QuotaExceededError') skipped.full++;
      else skipped.failed++;
    }
  }
  if (added.length && library.persistent)
    navigator.storage?.persist?.().catch(() => {});
  notify(
    [
      added.length && `${added.length}曲を追加しました。`,
      skipped.same && `${skipped.same}曲は追加済みです。`,
      skipped.bad && `${skipped.bad}件はMP3ではありません。`,
      skipped.full && `${skipped.full}曲は容量が足りず、追加していません。`,
      skipped.failed && `${skipped.failed}曲は読み込めませんでした。`,
    ]
      .filter(Boolean)
      .join(''),
  );
  upcoming = null;
  if (added.length) {
    el('search').value = '';
    settings.liked = false;
    if (settings.random) makeOrder(audio.paused ? added[0] : currentId);
    if (audio.paused) return choose(added[0]);
  }
  drawList();
  prepareNext();
}

let removing = null;
function askRemove(track) {
  removing = track.id;
  el('removeText').textContent =
    `「${track.title}」と登録した歌詞・コード・TAB譜を、この端末のSonarisから消します。元のMP3ファイルは消えません。`;
  el('remove').showModal();
}

async function removeTrack(id) {
  try {
    await library.remove(id);
  } catch {
    return notify('削除できませんでした。');
  }
  tracks = tracks.filter((track) => track.id !== id);
  order = order.filter((item) => item !== id);
  upcoming = null;
  if (id === currentId) unload();
  notify('削除しました。元のMP3ファイルは残っています。');
  drawList();
  prepareNext();
}

// ---- 再生 ----

function release() {
  if (audio.src) URL.revokeObjectURL(audio.src);
}

function unload() {
  loading++;
  audio.pause();
  release();
  audio.removeAttribute('src');
  audio.load();
  currentId = null;
  resumeAt = 0;
  sheets = {};
  showTrack();
  saveSettings();
}

function paintCover(node, cover) {
  node.style.backgroundImage = typeof cover === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(cover) ? 'url("' + cover + '")' : '';
}

function drawCover() {
  const track = current();
  el('art').disabled = !track;
  el('clearCover').hidden = !track?.cover;
  paintCover(el('art'), track?.cover);
  paintCover(el('miniArt'), track?.cover);
}

async function prepareCover(file) {
  if (!file.size || file.size > 5 * 1024 * 1024) throw new Error();
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const tag = String.fromCharCode(...bytes);
  const valid = (file.type === 'image/jpeg' && tag.startsWith('\xff\xd8\xff')) ||
    (file.type === 'image/png' && tag.startsWith('\x89PNG\r\n\x1a\n')) ||
    (file.type === 'image/webp' && tag.startsWith('RIFF') && tag.slice(8) === 'WEBP');
  if (!valid) throw new Error();
  const image = new Image();
  const url = URL.createObjectURL(file);
  try {
    image.src = url;
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = reject;
    });
    const { naturalWidth: w, naturalHeight: h } = image;
    if (!w || !h || w * h > 16000000 || Math.max(w, h) > 8192) throw new Error();
    const side = Math.min(w, h);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = Math.min(side, 384);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#07201a';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, (w - side) / 2, (h - side) / 2, side, side, 0, 0, canvas.width, canvas.height);
    const result = canvas.toDataURL('image/jpeg', 0.88);
    if (!result.startsWith('data:image/jpeg;base64,')) throw new Error();
    return result;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function connectCovers() {
  const picker = el('coverPicker');
  const dialog = el('coverDialog');
  const save = el('coverSave');
  const cancel = el('coverCancel');
  let selected;
  let busy = false;
  dialog.oncancel = event => { if (busy) event.preventDefault(); };
  cancel.onclick = () => dialog.close();
  dialog.onclose = () => el('coverPreview').removeAttribute('src');
  el('art').onclick = () => {
    selected = current();
    if (selected) picker.click();
  };
  picker.onchange = () => {
    const [file] = picker.files;
    const track = selected;
    picker.value = '';
    if (!file || !track) return;
    edit(track, file);
  };
  el('clearCover').onclick = () => edit(current(), null);

  async function edit(track, file) {
    const preview = el('coverPreview');
    el('coverTitle').textContent = file ? 'ジャケットを変更' : 'ジャケットを外しますか？';
    el('coverSong').textContent = track.title;
    el('coverHint').textContent = file ? 'ご自身の画像か使用許可のある画像だけを保存してください。' : 'この曲の表示を元の模様に戻します。元の画像ファイルは残ります。';
    el('coverError').textContent = '';
    save.textContent = file ? '保存' : '外す';
    save.disabled = preview.hidden = true;
    dialog.showModal();
    let cover = null;
    const commit = async () => {
      busy = save.disabled = cancel.disabled = true;
      try {
        const changed = await library.update(track.id, { cover });
        tracks = tracks.map(item => item.id === track.id ? changed : item);
        drawCover();
        drawList();
        dialog.close();
      } catch {
        el('coverError').textContent = '保存できませんでした。空き容量を確認してください。';
      } finally {
        busy = save.disabled = cancel.disabled = false;
      }
    };
    save.onclick = commit;
    try {
      if (file) cover = await prepareCover(file);
      if (!dialog.open || save.onclick !== commit) return;
      preview.src = cover || track.cover;
      save.disabled = preview.hidden = false;
    } catch {
      if (dialog.open && save.onclick === commit)
        el('coverError').textContent = '画像を読み込めません。PNG・JPEG・WebP、5 MiB以下、1600万画素以下、各辺8192px以下の画像を選んでください。';
    }
  }
}

function showTrack() {
  const track = current();
  el('title').textContent = track?.title ?? '好きな曲を聴こう';
  el('miniTitle').textContent = track?.title ?? '曲が選ばれていません';
  el('note').textContent = track
    ? formatSize(track.size)
    : 'この端末のMP3だけを再生します';
  drawCover();
  for (const id of ['art', 'miniArt'])
    el(id).style.setProperty('--hue', track ? hue(track.id) : 228);
  el('seek').disabled = true;
  if (!track) say('曲を選んでください');
  drawTime();
  drawSheet();
}

async function choose(id, play = true, time = 0) {
  const turn = ++loading;
  el('seek').disabled = true;
  const ready = upcoming?.id === id ? upcoming.blob : null;
  currentId = id;
  resumeAt = time;
  sheets = {};
  // 音源を待つ間に前の曲が鳴り続けないよう止める。曲送りの準備ができていれば待たない。
  if (!ready) audio.pause();
  let blob = ready;
  try {
    blob ??= await library.audio(id);
  } catch {}
  if (turn !== loading) return;
  release();
  if (!blob) {
    audio.removeAttribute('src');
    showTrack();
    drawList();
    return say('保存した音源を読めません。追加し直してください');
  }
  audio.src = URL.createObjectURL(blob);
  audio.playbackRate = Number(el('rate').value);
  showTrack();
  say(play ? '読み込み中' : '前回の続きから');
  drawList();
  const track = current();
  if ('mediaSession' in navigator && typeof MediaMetadata !== 'undefined')
    navigator.mediaSession.metadata = new MediaMetadata({ title: track.title, artist: 'Sonaris' });
  if (play) start();
  saveSettings();
  prepareNext();
  try {
    const found = await library.sheets(id);
    if (turn === loading) {
      sheets = found;
      drawSheet();
    }
  } catch {
    if (turn === loading) say('歌詞・譜面を読み込めませんでした');
  }
}

function start() {
  audio.play().catch((error) => {
    if (error.name === 'NotAllowedError') say('再生ボタンを押してください');
    else if (error.name !== 'AbortError')
      say('再生できません。別の曲を選んでください');
  });
}

function makeOrder(first = currentId) {
  const ids = tracks.map((track) => track.id);
  order = settings.random && first ? shuffled(ids, first) : ids;
}

async function prepareNext() {
  const id = currentId && target(order, currentId, 1, settings.repeat, false);
  if (!id || id === currentId || upcoming?.id === id) return;
  try {
    const blob = await library.audio(id);
    if (blob && target(order, currentId, 1, settings.repeat, false) === id)
      upcoming = { id, blob };
  } catch {}
}

function step(by, ended = false) {
  if (!tracks.length) return;
  if (!currentId) return choose(tracks[0].id);
  const id = target(order, currentId, by, settings.repeat, ended);
  if (id === null) {
    audio.currentTime = 0;
    say('再生終了');
    saveSettings();
  } else if (id === currentId) {
    audio.currentTime = 0;
    start();
  } else choose(id);
}

function drawTime() {
  const length = Number.isFinite(audio.duration) ? audio.duration : 0;
  const time = resumeAt || audio.currentTime || 0;
  const seek = el('seek');
  seek.max = length;
  seek.value = time;
  seek.style.setProperty('--done', (length ? (time / length) * 100 : 0) + '%');
  seek.setAttribute('aria-valuetext', `${clock(time)} / ${clock(length)}`);
  el('elapsed').textContent = clock(time);
  el('duration').textContent = clock(length);
  followLyrics(time);
}

function tick() {
  drawTime();
  if (!audio.paused) requestAnimationFrame(tick);
}

function showPlaying() {
  const playing = !audio.paused;
  el('play').innerHTML = icon(playing ? 'pause' : 'play');
  el('play').setAttribute('aria-label', playing ? '一時停止' : '再生');
  app.classList.toggle('playing', playing);
}

function seekByDigit(event) {
  if (event.defaultPrevented || event.repeat || event.isComposing || event.keyCode === 229 ||
      event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || !/^[0-9]$/.test(event.key)) return;
  const target = event.target;
  if (target.isContentEditable || target.closest('input, textarea, select, [role="textbox"]') ||
      document.querySelector('dialog[open]')) return;
  const length = audio.duration;
  if (!currentId || el('seek').disabled || audio.error || audio.readyState < 1 ||
      !Number.isFinite(length) || length <= 0) return;
  event.preventDefault();
  seekTo(length * (Number(event.key) / 10));
}

function seekTo(time) {
  resumeAt = 0;
  audio.currentTime = time;
  handsOff = 0;
  drawTime();
}

audio.onloadedmetadata = () => {
  if (resumeAt && resumeAt < audio.duration) audio.currentTime = resumeAt;
  resumeAt = 0;
  el('seek').disabled = false;
  drawTime();
};
audio.onplaying = () => {
  say('再生中');
  requestAnimationFrame(tick);
};
audio.onplay = showPlaying;
audio.onpause = () => {
  showPlaying();
  if (!audio.ended && audio.src) say('一時停止');
  saveSettings();
};
audio.onseeked = drawTime;
audio.onended = () => step(1, true);
audio.onerror = () => {
  if (audio.getAttribute('src')) say('再生できません。別の曲を選んでください');
};
let savedAt = 0;
audio.ontimeupdate = () => {
  if (Math.abs(audio.currentTime - savedAt) < 5) return;
  savedAt = audio.currentTime;
  saveSettings();
};

// ---- 歌詞・コード・TAB譜 ----

function drawSheet() {
  mode = settings.mode;
  for (const tab of all('[role=tab]')) {
    const chosen = tab.dataset.mode === mode;
    tab.setAttribute('aria-selected', String(chosen));
    tab.tabIndex = chosen ? 0 : -1;
  }
  const box = el('sheet');
  const sheet = sheets[mode];
  box.setAttribute('aria-labelledby', 'tab-' + mode);
  box.className = 'sheet ' + mode;
  box.style.setProperty('--zoom', settings.zoom);
  box.scrollTo(0, 0);
  lines = null;
  handsOff = 0;
  el('source').textContent = sheet?.name ?? '';
  for (const id of ['smaller', 'larger', 'edit']) el(id).hidden = !sheet;
  if (!sheet) return box.replaceChildren(emptySheet());
  if (mode === 'lyrics') drawLyrics(box, sheet.text);
  else if (mode === 'chords') box.replaceChildren(...parseChords(sheet.text).map(chordLine));
  else {
    const pre = document.createElement('pre');
    pre.textContent = sheet.text;
    box.replaceChildren(pre);
  }
  drawTime();
}

function emptySheet() {
  const box = document.createElement('div');
  const text = document.createElement('p');
  box.className = 'empty';
  if (!currentId) {
    text.textContent = '曲を選ぶと、歌詞・コード・TAB譜を曲ごとに登録できます。';
    box.append(text);
    return box;
  }
  const note = document.createElement('p');
  const write = document.createElement('button');
  const file = document.createElement('button');
  text.textContent = MODES[mode].hint;
  note.textContent = '自分で用意したものか、利用の許可を得たものだけを使ってください。';
  write.type = file.type = 'button';
  write.textContent = '入力する';
  write.onclick = openEditor;
  file.textContent = 'ファイルを選ぶ';
  file.className = 'primary';
  file.onclick = () => {
    openEditor();
    pickSheet();
  };
  box.append(text, file, write, note);
  return box;
}

function drawLyrics(box, text) {
  const lyrics = parseLyrics(text);
  const nodes = lyrics.lines.map((line) => {
    const node = document.createElement(lyrics.timed ? 'button' : 'p');
    node.textContent = line.text || (lyrics.timed ? '♪' : '\u00a0');
    if (lyrics.timed) {
      node.type = 'button';
      node.onclick = () => seekTo(line.time);
    }
    return node;
  });
  if (lyrics.skipped) {
    const note = document.createElement('p');
    note.className = 'aside';
    note.textContent = `時刻のない${lyrics.skipped}行は表示していません。`;
    nodes.unshift(note);
    lyrics.lines.unshift({ time: -1 });
  }
  box.replaceChildren(...nodes);
  if (lyrics.timed) lines = { lines: lyrics.lines, nodes, active: null };
}

function chordLine(line) {
  const row = document.createElement('div');
  if (line.note !== undefined) {
    row.className = 'aside';
    row.textContent = line.note;
  } else if (line.parts) {
    row.className = 'chordline';
    for (const part of line.parts) {
      const cell = document.createElement('span');
      const chord = document.createElement('b');
      const word = document.createElement('span');
      chord.textContent = part.chord || '\u00a0';
      word.textContent = part.text || '\u00a0';
      cell.append(chord, word);
      row.append(cell);
    }
  } else {
    row.className = 'verbatim';
    row.textContent = line.text || '\u00a0';
  }
  return row;
}

function followLyrics(time) {
  if (!lines) return;
  const active = lineAt(lines.lines, time);
  if (active === lines.active) return;
  lines.nodes[lines.active]?.removeAttribute('aria-current');
  lines.active = active;
  const node = lines.nodes[active];
  if (!node) return;
  if (node.type === 'button') node.setAttribute('aria-current', 'true');
  // 自分でスクロールした直後は、読んでいる位置を動かさない。
  if (performance.now() < handsOff) return;
  const box = el('sheet');
  box.scrollTo({
    top: node.offsetTop - (box.clientHeight - node.offsetHeight) / 2,
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
  });
}

let editing = null; // 開いたときの曲と種類。編集中に曲が進んでも保存先は変わらない
function openEditor() {
  editing = { id: currentId, mode, name: sheets[mode]?.name ?? '' };
  el('editorTitle').textContent = `${current().title} の${MODES[mode].name}`;
  el('editorHint').textContent = MODES[mode].hint;
  el('text').value = sheets[mode]?.text ?? '';
  el('text').placeholder = MODES[mode].example;
  el('editorError').textContent = '';
  el('detach').hidden = !sheets[mode];
  el('estimateBox').hidden = mode === 'lyrics';
  el('tuningBox').hidden = mode !== 'tab';
  el('estimate').textContent = mode === 'tab' ? 'TAB候補を推定' : 'コード候補を推定';
  el('suggestions').textContent = '';
  el('appendEstimate').hidden = true;
  el('editor').showModal();
}

async function suggest(file) {
  const session = editing;
  const id = session.id;
  const run = session.run = Symbol();
  const valid = () => session === editing && session.run === run && el('editor').open;
  const out = el('suggestions');
  el('appendEstimate').hidden = true;
  out.textContent = '解析中…';
  try {
    if (currentId !== id || el('seek').disabled || !Number.isFinite(audio.duration))
      throw new Error('元の曲を選び直してください。');
    const duration = audio.duration;
    const offset = audio.currentTime;
    const blob = file || await library.audio(id);
    if (!blob || blob.size > 55 * 1024 ** 2 || duration > 300)
      throw new Error('5分以内・55 MiB以下の曲を選んでください。');
    if (!valid()) return;
    const bytes = await blob.arrayBuffer();
    if (!valid()) return;
    const view = new DataView(bytes);
    if (file && (bytes.byteLength < 12 || view.getUint32(0) !== 0x52494646 || view.getUint32(8) !== 0x57415645))
      throw new Error('同じ曲の分離済みWAVを指定してください。');
    const decoder = new OfflineAudioContext(1, 1, 11025);
    const decoded = await decoder.decodeAudioData(bytes);
    if (!valid()) return;
    if (file && Math.abs(decoded.duration - duration) > 0.25)
      throw new Error('元の曲と長さが一致しません。');
    const rate = decoded.sampleRate;
    const start = Math.floor(offset * rate);
    const data = new Float32Array(Math.max(0, Math.min(rate * 30, decoded.length - start)));
    for (let c = 0; c < decoded.numberOfChannels; c++) {
      const channel = decoded.getChannelData(c);
      for (let i = 0; i < data.length; i++) data[i] += channel[start + i] / decoded.numberOfChannels;
    }
    const result = session.mode === 'tab'
      ? estimateTab(data, rate, offset, el('tuning').value)
      : estimateLines(data, rate, offset);
    out.textContent = result || '判定できる候補がありません。';
    el('appendEstimate').hidden = !result;
  } catch (error) {
    if (valid()) out.textContent = '解析できません。' + error.message;
  }
}

function pickSheet() {
  el('sheetPicker').accept = MODES[editing.mode].files;
  el('sheetPicker').click();
}

async function storeSheet(sheet) {
  const { id, mode: kind } = editing;
  try {
    // 別の種類をほかの画面で編集していても消さないよう、保存の直前に読み直す。
    const latest = { ...(await library.sheets(id)) };
    if (sheet) latest[kind] = sheet;
    else delete latest[kind];
    await library.saveSheets(id, latest);
    if (id === currentId) {
      sheets = latest;
      drawSheet();
    }
    el('editor').close();
  } catch {
    el('editorError').textContent = '保存できませんでした。端末の空き容量を確認してください。';
  }
}

// ---- 容量 ----

async function openCapacity() {
  el('songs').textContent = tracks.length + '曲';
  el('used').textContent = formatSize(total());
  el('limit').value = settings.limit;
  el('free').textContent = el('kept').textContent = '確認できません';
  el('capacityNote').textContent = library.persistent
    ? '上限を超える曲は追加しません。保存した曲を自動で消すこともありません。ブラウザの「サイトデータを削除」や、端末の空き不足で消えることがあるため、元のMP3は残してください。'
    : 'この開き方では端末に保存できません。画面を閉じると、曲・歌詞・譜面は消えます。';
  el('capacity').showModal();
  if (!library.persistent || !navigator.storage) return;
  try {
    const { quota = 0, usage = 0 } = await navigator.storage.estimate();
    el('free').textContent = '約 ' + formatSize(Math.max(0, quota - usage));
    el('kept').textContent = (await navigator.storage.persisted())
      ? '有効'
      : '無効（空きが減ると消えることがあります）';
  } catch {}
}

// ---- 操作 ----

function show(view) {
  app.dataset.view = view;
  for (const button of all('.views [data-view]'))
    if (button.dataset.view === view) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  if (view === 'stage' && lines) {
    lines.active = null;
    drawTime();
  }
}

function connectModeTips() {
  const buttons = [el('shuffle'), el('repeat')];
  function showOnly(active) {
    for (const button of buttons) button.classList.toggle('dismissed', button !== active);
  }
  for (const button of buttons) {
    button.onpointerenter = event => {
      if (event.pointerType !== 'mouse') return;
      showOnly(button);
      button.classList.add('mouse-over');
    };
    button.onpointerleave = () => button.classList.remove('mouse-over');
    button.onfocus = () => showOnly(button);
  }
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') showOnly(null);
  });
}

function drawModes() {
  el('shuffle').setAttribute('aria-label', settings.random ? 'シャッフル再生（オン）' : 'シャッフル再生（オフ）');
  el('shuffle').setAttribute('aria-pressed', String(settings.random));
  el('repeat').setAttribute('aria-pressed', String(settings.repeat !== 'off'));
  el('repeat').setAttribute('aria-label', REPEAT[settings.repeat]);
  el('repeat').querySelector('b').textContent = settings.repeat === 'one' ? '1' : '';
}

function clearSearch() {
  el('search').value = '';
  drawList();
  el('search').focus();
}

// Motion only changes a decorative CSS layer. Audio and time stay native.
function connectAmbient() {
  const control = el('ambient');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  function sync() {
    const enabled = settings.ambient && !reduced.matches;
    document.body.classList.toggle('drifting', enabled && !document.hidden);
    control.disabled = reduced.matches;
    control.textContent = reduced.matches ? '背景は静止中' : enabled ? '背景を止める' : '背景を動かす';
    control.setAttribute('aria-pressed', String(enabled));
  }
  control.onclick = () => {
    settings.ambient = !settings.ambient;
    sync();
    saveSettings();
  };
  document.addEventListener('visibilitychange', sync);
  reduced.addEventListener('change', sync);
  sync();
}

function connectPanels() {
  const bar = el('splitter');
  const main = bar.parentElement;
  const key = 'sonaris.libraryWidth';
  const min = 320;
  let preferred = null;
  let folded = false;
  let drag = null;
  try {
    const saved = Number(localStorage.getItem(key));
    if (Number.isSafeInteger(saved) && saved >= min) preferred = saved;
  } catch { /* 保存禁止でも操作できる */ }

  const available = () => main.clientWidth - bar.offsetWidth;
  const max = () => available() - 420;
  const clamp = value => Math.min(max(), Math.max(min, Math.round(value)));
  function draw(value = preferred) {
    if (!bar.offsetWidth) return;
    const width = folded ? 0 : clamp(value ?? available() * 5 / 11);
    main.style.setProperty('--library-width', width + 'px');
    main.classList.toggle('folded', folded);
    el('fold').textContent = folded ? '一覧を開く' : '一覧を閉じる';
    el('fold').setAttribute('aria-expanded', String(!folded));
    bar.setAttribute('aria-valuemin', folded ? 0 : min);
    bar.setAttribute('aria-valuemax', max());
    bar.setAttribute('aria-valuenow', width);
    bar.setAttribute('aria-valuetext', folded ? '閉じています' : width + 'ピクセル');
  }
  function save(value) {
    preferred = value === null ? null : clamp(value);
    folded = false;
    draw();
    try {
      if (preferred === null) localStorage.removeItem(key);
      else localStorage.setItem(key, String(preferred));
    } catch { /* この画面だけに反映 */ }
  }
  const toggle = () => { folded = !folded; draw(); };
  el('fold').onclick = toggle;
  bar.onclick = () => { if (folded) toggle(); };
  bar.ondblclick = () => save(null);
  bar.onkeydown = event => {
    if (drag || event.altKey || event.ctrlKey || event.metaKey) return;
    const width = Number(bar.getAttribute('aria-valuenow'));
    const actions = {
      ArrowLeft: () => save(width - 16), ArrowRight: () => save(width + 16),
      Home: () => save(min), End: () => save(max()), Enter: toggle,
    };
    if (!Object.hasOwn(actions, event.key)) return;
    event.preventDefault();
    actions[event.key]();
  };
  bar.onpointerdown = event => {
    if (event.button !== 0 || drag || folded) return;
    bar.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, x: event.clientX, width: el('library').offsetWidth };
  };
  bar.onpointermove = event => {
    if (drag?.id === event.pointerId) draw(drag.width + event.clientX - drag.x);
  };
  bar.onpointerup = event => {
    if (drag?.id !== event.pointerId) return;
    const { width, x } = drag;
    drag = null;
    if (bar.offsetWidth && x !== event.clientX) save(width + event.clientX - x);
    else draw();
  };
  bar.onlostpointercapture = () => { drag = null; draw(); };
  window.addEventListener('resize', () => { drag = null; draw(); });
  draw();
}

function connect() {
  connectCovers();
  connectPanels();
  connectModeTips();
  connectAmbient();
  el('clearSearch').onclick = clearSearch;
  el('search').onkeydown = (event) => {
    if (event.key === 'Escape' && !event.isComposing) {
      event.preventDefault();
      clearSearch();
    }
  };
  for (const button of all('[data-add]')) button.onclick = () => el('picker').click();
  el('picker').onchange = async () => {
    const files = [...el('picker').files];
    el('picker').value = '';
    if (files.length) await addFiles(files);
  };
  el('search').oninput = drawList;
  el('filterAll').onclick = () => filterLiked(false);
  el('filterLiked').onclick = () => filterLiked(!settings.liked);
  el('play').onclick = () => {
    if (!currentId) return step(1);
    if (audio.paused) start();
    else audio.pause();
  };
  el('prev').onclick = () => step(-1);
  el('next').onclick = () => step(1);
  el('seek').setAttribute('aria-description', el('seek').title);
  document.addEventListener('keydown', seekByDigit);
  el('seek').oninput = () => seekTo(Number(el('seek').value));
  el('shuffle').onclick = () => {
    settings.random = !settings.random;
    makeOrder();
    changeOrder();
  };
  el('repeat').onclick = () => {
    const kinds = Object.keys(REPEAT);
    settings.repeat = kinds[(kinds.indexOf(settings.repeat) + 1) % kinds.length];
    changeOrder();
  };
  el('rate').onchange = () => (audio.playbackRate = Number(el('rate').value));
  el('volume').oninput = () => {
    settings.volume = audio.volume = Number(el('volume').value);
    el('volume').style.setProperty('--done', settings.volume * 100 + '%');
    saveSettings();
  };
  for (const button of all('.views [data-view]'))
    button.onclick = () => show(button.dataset.view);
  el('mini').onclick = () => show('stage');

  const tabs = all('[role=tab]');
  tabs.forEach((tab, i) => {
    tab.onclick = () => {
      settings.mode = tab.dataset.mode;
      drawSheet();
      saveSettings();
    };
    tab.onkeydown = (event) => {
      const by = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      if (!by) return;
      event.preventDefault();
      const next = tabs[(i + by + tabs.length) % tabs.length];
      next.click();
      next.focus();
    };
  });
  for (const [id, by] of [
    ['smaller', -0.1],
    ['larger', 0.1],
  ])
    el(id).onclick = () => {
      settings.zoom = Math.round(Math.min(2, Math.max(0.7, settings.zoom + by)) * 10) / 10;
      el('sheet').style.setProperty('--zoom', settings.zoom);
      saveSettings();
    };
  for (const name of ['wheel', 'touchmove', 'pointerdown'])
    el('sheet').addEventListener(name, () => (handsOff = performance.now() + 4000), {
      passive: true,
    });
  el('edit').onclick = openEditor;
  el('fromFile').onclick = pickSheet;
  el('tuning').onchange = () => {
    editing.run = null;
    el('suggestions').textContent = '';
    el('appendEstimate').hidden = true;
  };
  el('estimate').onclick = () => suggest();
  el('estimateFile').onclick = () => el('partPicker').click();
  el('partPicker').onchange = () => {
    const [file] = el('partPicker').files;
    el('partPicker').value = '';
    if (file) suggest(file);
  };
  el('appendEstimate').onclick = () => {
    const box = el('text');
    box.value += (box.value ? '\n' : '') + el('suggestions').textContent;
    el('appendEstimate').hidden = true;
    box.focus();
  };
  el('sheetPicker').onchange = async () => {
    const file = el('sheetPicker').files[0];
    el('sheetPicker').value = '';
    if (!file) return;
    try {
      el('text').value = decodeText(await file.slice(0, 1024 * 1024).arrayBuffer());
      editing.name = file.name;
      el('editorError').textContent = '';
    } catch (error) {
      el('editorError').textContent = error.message + '。';
    }
  };
  el('save').onclick = () => {
    const text = el('text').value;
    if (!text.trim())
      return (el('editorError').textContent = '内容を入れてください。');
    try {
      decodeText(new TextEncoder().encode(text).buffer);
    } catch (error) {
      return (el('editorError').textContent = error.message + '。');
    }
    return storeSheet({ text, name: editing.name });
  };
  el('detach').onclick = () => storeSheet(null);
  el('removeNow').onclick = () => {
    el('remove').close();
    return removeTrack(removing);
  };
  el('storage').onclick = openCapacity;
  el('limit').onchange = () => {
    const limit = Math.round(Number(el('limit').value));
    if (limit >= 1 && limit <= 500) settings.limit = limit;
    el('limit').value = settings.limit;
    saveSettings();
    drawList();
  };
  addEventListener('pagehide', saveSettings);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) saveSettings();
  });
  if ('mediaSession' in navigator)
    for (const [action, handler] of [
      ['nexttrack', () => step(1)],
      ['previoustrack', () => step(-1)],
    ])
      try {
        navigator.mediaSession.setActionHandler(action, handler);
      } catch {}
}

function filterLiked(liked) {
  settings.liked = liked;
  drawList();
  saveSettings();
}

function changeOrder() {
  upcoming = null;
  drawModes();
  saveSettings();
  prepareNext();
}

async function begin() {
  restoreSettings();
  library = await openLibrary();
  tracks = (await library.tracks()).sort((a, b) => a.added - b.added);
  audio.volume = el('volume').value = settings.volume;
  el('volume').style.setProperty('--done', settings.volume * 100 + '%');
  connect();
  drawModes();
  const { id, time } = settings;
  if (tracks.some((track) => track.id === id)) {
    makeOrder(id);
    await choose(id, false, time);
  } else {
    makeOrder();
    showTrack();
    drawList();
  }
  if (!library.persistent)
    notify('この開き方では端末に保存できません。画面を閉じると曲は消えます。');
  if (globalThis.isSecureContext && 'serviceWorker' in navigator && location.protocol !== 'file:')
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  app.dataset.ready = 'true';
}

begin().catch(() => notify('保存した曲を読み込めませんでした。画面を開き直してください。'));

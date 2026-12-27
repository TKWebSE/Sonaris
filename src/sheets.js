// 歌詞（TXT / LRC）、コード（ChordPro / テキスト）、TAB 譜の読み取り。
// 結果はただの文字列なので、描画側は textContent だけを使う（HTML としては扱わない）。

export const SHEET_LIMIT = 512 * 1024;

// UTF-8 と UTF-16 に加え、日本語の LRC に多い Shift_JIS も読む。
export function decodeText(buffer) {
  const bytes = new Uint8Array(buffer);
  if (bytes.length > SHEET_LIMIT)
    throw new Error('テキストは 512 KB までです');
  const mark = (bytes[0] << 8) | bytes[1];
  const encodings =
    mark === 0xfffe
      ? ['utf-16le']
      : mark === 0xfeff
        ? ['utf-16be']
        : ['utf-8', 'shift_jis'];
  for (const encoding of encodings) {
    try {
      const text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
      if (!text.includes('\0')) return text;
    } catch {}
  }
  throw new Error('テキストファイルとして読めません');
}

const linesOf = (text) => text.split(/\r\n|\r|\n/);

// 時刻付きの行が1つでもあれば LRC、なければ普通の歌詞として返す。
export function parseLyrics(text) {
  const shift = /^\s*\[offset:\s*([+-]?\d+)\s*\]/im.exec(text);
  const offset = shift ? Number(shift[1]) / 1000 : 0;
  const timed = [];
  const plain = [];
  for (const raw of linesOf(text)) {
    let rest = raw.trim();
    const times = [];
    let match;
    while (
      (match = /^\[(\d{1,3}):([0-5]?\d)(?:[.:](\d{1,3}))?\]\s*/.exec(rest))
    ) {
      times.push(+match[1] * 60 + +match[2] + Number('0.' + (match[3] ?? 0)));
      rest = rest.slice(match[0].length);
    }
    if (times.length) {
      const words = rest.replace(/<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>\s*/g, '');
      for (const time of times)
        timed.push({ time: Math.max(0, time - offset), text: words });
    } else if (!/^\[[a-z#]+:.*\]$/i.test(rest)) plain.push({ text: raw });
  }
  if (!timed.length) return { timed: false, lines: plain, skipped: 0 };
  timed.sort((a, b) => a.time - b.time);
  return {
    timed: true,
    lines: timed,
    skipped: plain.filter((line) => line.text.trim()).length,
  };
}

// 再生位置で歌っている行。最初の行より前は -1。
export function lineAt(lines, time) {
  let low = 0;
  let high = lines.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (lines[middle].time <= time) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}

const ROOT = '[A-G][#b♯♭]?';
const CHORD = new RegExp(
  `^(?:${ROOT}(?:maj|min|dim|aug|sus|add|omit|alt|no|m|M|[-0-9+°øΔ#b♯♭(),])*(?:/${ROOT})?|N\\.?C\\.?)$`,
);

function chordParts(line) {
  const parts = [];
  let chord = '';
  let text = '';
  let found = false;
  for (const piece of line.split(/(\[[^\]]*\])/)) {
    const name = /^\[(.*)\]$/.exec(piece)?.[1].trim();
    if (name !== undefined && CHORD.test(name)) {
      if (chord || text) parts.push({ chord, text });
      chord = name;
      text = '';
      found = true;
    } else text += piece;
  }
  if (chord || text) parts.push({ chord, text });
  return found ? parts : null;
}

// [C] のようなコードは歌詞の上に置く。それ以外の行は、桁がずれないよう等幅のまま返す。
export function parseChords(text) {
  const lines = [];
  let verbatim = false;
  for (const raw of linesOf(text)) {
    const directive = /^\s*\{\s*([a-z_]+)\s*(?::\s*(.*?))?\s*\}\s*$/i.exec(raw);
    if (directive) {
      const [, name, value] = directive;
      if (/^(start_of_tab|sot)$/i.test(name)) verbatim = true;
      if (/^(end_of_tab|eot)$/i.test(name)) verbatim = false;
      if (
        value &&
        /^(title|t|subtitle|st|artist|key|capo|tempo|comment|c|ci|start_of_\w+|so\w)$/i.test(
          name,
        )
      ) {
        const label = { key: 'Key ', capo: 'Capo ', tempo: 'Tempo ' };
        lines.push({ note: (label[name.toLowerCase()] ?? '') + value });
      }
      continue;
    }
    if (!verbatim && raw.startsWith('#')) continue;
    const parts = verbatim ? null : chordParts(raw);
    lines.push(parts ? { parts } : { text: raw });
  }
  return lines;
}

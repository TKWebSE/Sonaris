import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SHEET_LIMIT,
  decodeText,
  lineAt,
  parseChords,
  parseLyrics,
} from '../src/sheets.js';

test('LRC は時刻順に並べ、くり返し・補正・単語の時刻を扱う', () => {
  const { timed, lines, skipped } = parseLyrics(
    '[ti:練習]\r\n[offset:+500]\r\n[00:10.50][01:02]くり返し\r\n[00:05.250] <00:05.25>はじ <00:06.00>まり\r\n時刻なし\r\n[00:00.1]\r\n',
  );
  assert.equal(timed, true);
  assert.equal(skipped, 1);
  assert.deepEqual(lines, [
    { time: 0, text: '' },
    { time: 4.75, text: 'はじ まり' },
    { time: 10, text: 'くり返し' },
    { time: 61.5, text: 'くり返し' },
  ]);
  assert.deepEqual(
    [-1, 0, 4.74, 4.75, 30, 999].map((t) => lineAt(lines, t)),
    [-1, 0, 0, 1, 2, 3],
  );
});

test('時刻のない歌詞は空行も含めてそのまま', () => {
  const text = '一行目\n\n  [サビ]\n<b>太字</b>';
  assert.deepEqual(parseLyrics(text), {
    timed: false,
    skipped: 0,
    lines: text.split('\n').map((line) => ({ text: line })),
  });
});

test('ChordPro のコードだけを歌詞の上に分ける', () => {
  assert.deepEqual(
    parseChords(
      '{title: 練習}\n{capo: 2}\n# メモ\nさ[C]いた[F#m7b5/E]\n[Chorus]\n[Bridge]と[Dadd9]\n{sot}\ne|--[3]--|\n{eot}\nC    G\n{unknown: x}',
    ),
    [
      { note: '練習' },
      { note: 'Capo 2' },
      {
        parts: [
          { chord: '', text: 'さ' },
          { chord: 'C', text: 'いた' },
          { chord: 'F#m7b5/E', text: '' },
        ],
      },
      { text: '[Chorus]' },
      {
        parts: [
          { chord: '', text: '[Bridge]と' },
          { chord: 'Dadd9', text: '' },
        ],
      },
      { text: 'e|--[3]--|' },
      { text: 'C    G' },
    ],
  );
  for (const name of ['Am', 'Bb', 'Gsus4', 'CM7', 'E7(#9)', 'Cdim', 'N.C.', 'D/F#'])
    assert.ok(parseChords(`[${name}]`)[0].parts, name);
  for (const name of ['Ending', 'A.S.', '1', 'Fine', ''])
    assert.ok(!parseChords(`[${name}]`)[0].parts, name);
});

test('文字コードと上限', () => {
  const read = (...bytes) => decodeText(new Uint8Array(bytes).buffer);
  assert.equal(read(0xef, 0xbb, 0xbf, 0xe3, 0x81, 0x82), 'あ');
  assert.equal(read(0x82, 0xa0), 'あ');
  assert.equal(read(0xff, 0xfe, 0x42, 0x30), 'あ');
  assert.equal(read(0xfe, 0xff, 0x30, 0x42), 'あ');
  assert.throws(() => read(0x49, 0x44, 0x33, 0), /テキスト/);
  assert.throws(() => read(0xff, 0xfb, 0x90, 0x64), /テキスト/);
  assert.throws(() => decodeText(new ArrayBuffer(SHEET_LIMIT + 1)), /512 KB/);
});

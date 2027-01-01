import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateChord, estimateLines } from '../src/estimate.js';
import { parseChords } from '../src/sheets.js';

const rate = 11025;
const tone = notes => Float32Array.from({ length: rate }, (_, i) =>
  notes.reduce((sum, midi) => sum + 0.15 * Math.sin(2 * Math.PI * 440 * 2 ** ((midi - 69) / 12) * i / rate), 0));

test('孤立した合成三和音を転回しても判別し、単音や無音は補わない', () => {
  assert.equal(estimateChord(tone([64, 67, 72]), rate).name, 'C');
  assert.equal(estimateChord(tone([57, 60, 64]), rate).name, 'Am');
  assert.equal(estimateChord(tone([60]), rate), null);
  assert.equal(estimateLines(tone([]), rate, 0), '');
  const line = estimateLines(tone([60, 64, 67]), rate, 7);
  assert.match(line, /7.00秒/);
  assert.equal(parseChords(line)[0].parts[0].chord, 'C');
});

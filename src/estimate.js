// 端末内の短い窓だけを解析する。推定できない時間は前後から補わない。
const pitchNames = 'C C# D D# E F F# G G# A A# B'.split(' ');
const triads = pitchNames.flatMap((name, root) => [4, 3].map(third => ({
  name: name + (third === 3 ? 'm' : ''),
  notes: [root, (root + third) % 12, (root + 7) % 12],
})));

export function estimateChord(samples, rate) {
  const bins = new Float64Array(12);
  // Hann窓を通した信号の半音ごとの強度をGoertzel法で比較する。
  const windowed = Float64Array.from(samples, (x, i) =>
    x * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / samples.length)));
  for (let note = 36; note <= 84; note++) {
    const coefficient = 2 * Math.cos(2 * Math.PI * 440 * 2 ** ((note - 69) / 12) / rate);
    let a = 0, b = 0;
    for (let i = 0; i < windowed.length; i++) {
      const next = windowed[i] + coefficient * a - b;
      b = a;
      a = next;
    }
    bins[note % 12] += Math.sqrt(Math.max(0, a * a + b * b - coefficient * a * b));
  }
  const total = bins.reduce((a, b) => a + b);
  if (total < samples.length * 0.001) return null;
  const ranked = triads.map(({ name, notes }) => {
    const values = notes.map(n => bins[n] / total);
    return { name, score: values.reduce((a, b) => a + b), weakest: Math.min(...values) };
  }).sort((a, b) => b.score - a.score);
  const [best, second] = ranked;
  if (best.weakest < 0.08 || best.score < 0.62 || best.score - second.score < 0.055) return null;
  return { name: best.name, strength: Math.round(100 * best.score) };
}

export function estimateLines(pcm, rate, offset) {
  const lines = [];
  const size = Math.round(rate / 2);
  let last;
  for (let i = 0; i + size <= pcm.length; i += size) {
    const chord = estimateChord(pcm.subarray(i, i + size), rate);
    if (chord && chord.name !== last)
      lines.push('[' + chord.name + '] ' + (offset + i / rate).toFixed(2) + '秒　適合度 ' + chord.strength + '%');
    if (!chord && last) lines.push((offset + i / rate).toFixed(2) + '秒　未判定');
    last = chord?.name;
  }
  return lines.join('\n');
}

// 正規化差分の最初の深い谷から、単音が安定している区間の周期を求める。
function stablePitch(data, rate) {
  const limit = Math.ceil(rate / 70);
  const width = data.length - limit;
  const cost = new Float64Array(limit + 1);
  let sum = 0;
  for (let lag = 1; lag <= limit; lag++) {
    let diff = 0;
    for (let i = 0; i < width; i++) diff += (data[i] - data[i + lag]) ** 2;
    sum += diff;
    cost[lag] = sum ? diff * lag / sum : 1;
  }
  if (sum / (limit * width) < 0.00001) return null;
  for (let lag = Math.floor(rate / 1400); lag < limit; lag++) {
    const [a,b,c] = [cost[lag - 1], cost[lag], cost[lag + 1]];
    if (b > 0.09 || b >= a || b >= c) continue;
    const period = lag + (a - c) / (2 * (a - 2 * b + c));
    const pitch = 69 + 12 * Math.log2(rate / period / 440);
    if (Math.abs(pitch - Math.round(pitch)) > 0.38) return null;
    return Math.round(pitch);
  }
  return null;
}

export function estimateTab(data, rate, offset, tuning) {
  const strings = [64, 59, 55, 50, 45, tuning === 'drop' ? 38 : 40];
  const size = Math.round(rate / 8);
  const rows = [];
  let last;
  for (let i = 0; i + size <= data.length; i += size) {
    const midi = stablePitch(data.subarray(i, i + size), rate);
    const changed = midi !== last;
    last = midi;
    if (!changed || midi === null) continue;
    const positions = strings.map((open, index) => ({ string: index + 1, fret: midi - open }))
      .filter(p => p.fret >= 0 && p.fret <= 24);
    if (!positions.length) continue;
    const note = pitchNames[midi % 12] + (Math.floor(midi / 12) - 1);
    rows.push({ time: (offset + i / rate).toFixed(2), note, positions });
  }
  if (!rows.length) return '';
  const result = [tuning === 'drop' ? 'Drop D' : 'Standard'];
  for (let start = 0; start < rows.length; start += 8) {
    const group = rows.slice(start, start + 8);
    result.push(...group.map(r => r.time + '秒 ' + r.note + ' 候補 ' +
      r.positions.map(p => p.string + '弦' + p.fret + 'F').join(' / ')));
    strings.forEach((open, index) => {
      const cells = group.map(({positions:[p]}) => p.string === index + 1 ? String(p.fret).padStart(3, '-') + '-' : '----');
      result.push(pitchNames[open % 12] + '|' + cells.join('') + '|');
    });
  }
  return result.join('\n');
}

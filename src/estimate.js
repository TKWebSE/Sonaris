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

import { glass } from './theme';

// 文字が暗いガラスの面・押した面の上でも読めること（4.5:1 以上）。
test('ガラスの面でも文字のコントラストが足りる', () => {
  const luminance = (hex: string) => {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const l = c.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2];
  };
  const ratio = (a: string, b: string) => {
    const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
  };
  // 半透明の面は背景に重ねたときの色で確かめる。
  const over = (rgba: string, base: string) => {
    const [r, gr, b, a] = rgba.match(/[\d.]+/g)!.map(Number);
    const under = [1, 3, 5].map((i) => parseInt(base.slice(i, i + 2), 16));
    return (
      '#' +
      [r, gr, b]
        .map((v, i) => Math.round(v * a + under[i] * (1 - a)).toString(16).padStart(2, '0'))
        .join('')
    );
  };
  const surface = over(glass.surface, glass.bg);
  const pressed = over(glass.pressed, surface);
  for (const background of [glass.bg, surface, pressed]) {
    expect(ratio(glass.text, background)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(glass.muted, background)).toBeGreaterThanOrEqual(4.5);
  }
  expect(ratio(glass.ink, glass.violet)).toBeGreaterThanOrEqual(4.5);
  expect(ratio(glass.ink, '#7486ea')).toBeGreaterThanOrEqual(4.5);
});

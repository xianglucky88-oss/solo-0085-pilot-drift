// 把右轨的短脉冲整理成按时间顺序排列的脉冲中心。
// 极性反接只改变样值符号，因此这里一律按绝对值找脉冲。
export function detectPulses(samples) {
  let peak = 0;
  for (let i = 0; i < samples.length; i++) peak = Math.max(peak, Math.abs(samples[i]));
  if (peak < 1e-5) return { positions: [], duty: 0, widths: [] };

  const threshold = peak * .35;
  const spans = [];
  let start = -1, high = -1, highIndex = -1, above = 0;
  for (let i = 0; i < samples.length; i++) {
    const magnitude = Math.abs(samples[i]);
    if (magnitude >= threshold) {
      if (start < 0) start = i;
      if (magnitude > high) { high = magnitude; highIndex = i; }
      above++;
    } else if (start >= 0) {
      spans.push([start, i, highIndex]);
      start = -1; high = -1;
    }
  }
  if (start >= 0) spans.push([start, samples.length, highIndex]);

  // 双极性的短脉冲会在过零处把高幅段切成两段，间隔只有一个样帧时合回同一个脉冲。
  const merged = [];
  for (const span of spans) {
    const last = merged.at(-1);
    if (last && span[0] - last[1] <= 1) {
      last[1] = span[1];
      if (Math.abs(samples[span[2]]) > Math.abs(samples[last[2]])) last[2] = span[2];
    } else merged.push([...span]);
  }

  return {
    positions: merged.map(span => refine(samples, span[2])),
    duty: above / samples.length,
    widths: merged.map(span => span[1] - span[0]),
  };
}

// 在峰顶附近做抛物线插值，减少采样栅格给脉冲间隔带来的抖动。
function refine(samples, index) {
  if (index < 1 || index >= samples.length - 1) return index;
  const left = Math.abs(samples[index - 1]);
  const middle = Math.abs(samples[index]);
  const right = Math.abs(samples[index + 1]);
  const denominator = left - 2 * middle + right;
  if (Math.abs(denominator) < 1e-12) return index;
  const offset = .5 * (left - right) / denominator;
  return index + Math.max(-.5, Math.min(.5, offset));
}

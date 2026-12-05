// 校准片脉冲事件提取。
// 两路脉冲音量不同、波形可能是短点击/正弦猝发/高斯脉冲，这里用 |样值| 的
// 滑动包络 + 相对阈值 + 不应期找出每个脉冲的唯一峰位，再用抛物线插值把
// 事件时刻 refine 到亚帧。两路脉冲形状一致（只相差增益与固定时延），
// 因此相对阈值与插值偏差对两路是共模的，时差估计不受音量影响。

export const pulseEventDefaults = {
  smoothSeconds: 0.0006,
  minGapSeconds: 0.004,
  thresholdRatio: 0.35,
  absoluteFloor: 1e-5,
};

export function pulseEvents(samples, rate, options = {}) {
  if (!Number.isFinite(rate) || rate <= 0) throw new Error('采样率无效。');
  const { smoothSeconds, minGapSeconds, thresholdRatio, absoluteFloor } = { ...pulseEventDefaults, ...options };
  const n = samples.length;
  if (n === 0) return [];

  const smooth = Math.max(1, Math.round(rate * smoothSeconds));
  const half = smooth >> 1;
  const minGap = Math.max(1, Math.round(rate * minGapSeconds));

  const envelope = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const from = Math.max(0, i - half);
    const to = Math.min(n - 1, i + half);
    let sum = 0;
    for (let k = from; k <= to; k++) sum += Math.abs(samples[k]);
    envelope[i] = sum / (to - from + 1);
  }

  let peakEnvelope = 0;
  for (let i = 0; i < n; i++) peakEnvelope = Math.max(peakEnvelope, envelope[i]);
  // 阈值只跟包络自身的峰比较：窄脉冲经平滑后包络峰远小于样值峰，
  // 不能再用原始样值峰的比例做底，否则短点击会整颗漏检。
  const threshold = Math.max(peakEnvelope * thresholdRatio, absoluteFloor);

  const events = [];
  let cursor = 0;
  while (cursor < n) {
    if (envelope[cursor] < threshold) { cursor++; continue; }
    let regionEnd = cursor;
    while (regionEnd < n && envelope[regionEnd] >= threshold) regionEnd++;
    let peak = cursor;
    for (let k = cursor + 1; k < regionEnd; k++) {
      if (envelope[k] > envelope[peak]) peak = k;
    }
    let time = peak;
    if (peak > 0 && peak < n - 1) {
      const y0 = envelope[peak - 1];
      const y1 = envelope[peak];
      const y2 = envelope[peak + 1];
      const denominator = y0 - 2 * y1 + y2;
      if (denominator < 0) {
        const delta = 0.5 * (y0 - y2) / denominator;
        if (Number.isFinite(delta) && Math.abs(delta) <= 1) time = peak + delta;
      }
    }
    events.push({ time, peak: envelope[peak], index: peak });
    // 跳过本脉冲尾部并遵守不应期，避免双极性猝发被切成多个事件。
    cursor = Math.max(regionEnd, peak + minGap);
  }
  return events;
}

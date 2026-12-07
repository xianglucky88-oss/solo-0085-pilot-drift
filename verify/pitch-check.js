// 物理正确性：校速后节目音高应稳定。
// 原始左轨 173Hz 分音因带速波动（约 ±9%）而抖动；校速后该分音瞬时频率应收敛到接近 173Hz。
// 用与导频相同的最大锁相幅度搜索估计节目分音频率，比较校速前后的离散程度。
import { exampleDualPilot } from '../domain/dual-pilot-sample.js';
import { calibrateDual } from '../domain/calibration-dual.js';

function estimateTrackFrequency(samples, rate, nominal, span = 0.12) {
  const block = Math.round(rate * 0.08);
  const hop = Math.round(rate * 0.05);
  const out = [];
  for (let start = 0; start + block <= samples.length; start += hop) {
    let best = -1, bestF = nominal;
    for (let g = 0; g <= 40; g++) {
      const f = nominal * (1 - span) + (2 * span * nominal * g) / 40;
      let sI = 0, sQ = 0, sW = 0;
      for (let j = start; j < start + block; j++) {
        const u = (j - start) / (block - 1);
        const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * u);
        sW += w;
        sI += w * samples[j] * Math.cos(2 * Math.PI * f * j / rate);
        sQ += w * (-samples[j] * Math.sin(2 * Math.PI * f * j / rate));
      }
      const mag = Math.hypot(sI, sQ) / sW;
      if (mag > best) { best = mag; bestF = f; }
    }
    out.push(bestF);
  }
  return out;
}

const stats = arr => {
  const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
  const sd = Math.sqrt(arr.reduce((a, b) => a + (b - mean) ** 2, 0) / arr.length);
  return { mean, sd, rel: sd / mean };
};

const demo = exampleDualPilot();
const result = calibrateDual(
  { rate: demo.rate, tracks: demo.tracks },
  demo.truth.pilotA, demo.truth.pilotB, demo.truth.switchWindow
);

// 跳过首尾与回退段附近，取中段稳定窗口比较
const raw = estimateTrackFrequency(demo.tracks[0], demo.rate, 173).filter((_, i) => i > 20 && i < 150);
const fixed = estimateTrackFrequency(result.samples, result.rate, 173).filter((_, i) => i > 20 && i < 150);
const sRaw = stats(raw);
const sFixed = stats(fixed);

console.log('173Hz 节目分音瞬时频率稳定性：');
console.log(`  校速前: 均值=${sRaw.mean.toFixed(2)}Hz 标准差=${sRaw.sd.toFixed(2)}Hz 相对抖动=${(sRaw.rel * 100).toFixed(2)}%`);
console.log(`  校速后: 均值=${sFixed.mean.toFixed(2)}Hz 标准差=${sFixed.sd.toFixed(2)}Hz 相对抖动=${(sFixed.rel * 100).toFixed(2)}%`);
console.log(`  抖动收敛倍数: ${(sRaw.sd / sFixed.sd).toFixed(1)}x`);
if (sFixed.rel >= sRaw.rel) throw new Error('校速后音高未收敛，校准无效。');
console.log('  ✓ 校速后节目音高显著稳定，物理校准有效。');

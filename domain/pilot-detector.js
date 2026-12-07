// 双导频窄带锁相检测。
// 频率估计用「最大锁相幅度网格搜索」：在标称频率 ±25% 范围内扫描候选频率，
// 取 Hann 加权复解调幅度最大者，并对幅度谱做三点抛物线插值细化。
// 该估计器只依赖复能量大小、不存在相位卷绕，因此对大幅失谐（实测 ±10% 以上）稳健，
// 也不受串音拍频零点影响。频率确定后再用该频率解调整块得到归一化稳定幅度。
// 两导频因串音同时出现、频率接近时，各自独立在自身标称附近搜索，故仍能区分频源。

import { windowSeconds } from './pilot-settings.js';

const HOP_SECONDS = 0.04; // 块步长 40ms（50% 重叠），块长沿用 80ms
const SEARCH_SPAN = 0.25; // 候选频率搜索范围：标称 ±25%
const SEARCH_GRID = 51; // 网格候选数
const MAX_DEVIATION = 0.2; // 瞬时频率偏离标称 ±20% 即判不可靠
const MIN_AMPLITUDE = 0.08; // 归一化锁相幅度下限（满幅为 1）

function medianSorted(values) {
  const m = Math.floor(values.length / 2);
  return values.length % 2 ? values[m] : (values[m - 1] + values[m]) / 2;
}

// 在区间 [start, end) 上对参考角频率 omegaRef 做 Hann 加权复解调，
// 返回按窗能量归一化的复振幅（模 = 纯音幅度）。
function complexDemod(samples, start, end, omegaRef) {
  const len = end - start;
  let sumW = 0, sumI = 0, sumQ = 0;
  for (let j = start; j < end; j++) {
    const u = (j - start) / Math.max(1, len - 1);
    const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * u);
    const ph = omegaRef * j;
    const x = samples[j];
    sumW += w;
    sumI += w * x * Math.cos(ph);
    sumQ += w * (-x * Math.sin(ph));
  }
  const norm = 2 / sumW;
  return { re: sumI * norm, im: sumQ * norm };
}

// 单块瞬时频率：标称附近网格搜索最大锁相幅度 + 抛物线插值细化。
function blockFrequency(samples, start, end, rate, nominal) {
  const lo = nominal * (1 - SEARCH_SPAN);
  const hi = nominal * (1 + SEARCH_SPAN);
  const mags = new Float64Array(SEARCH_GRID);
  let best = 0;
  for (let g = 0; g < SEARCH_GRID; g++) {
    const f = lo + ((hi - lo) * g) / (SEARCH_GRID - 1);
    const z = complexDemod(samples, start, end, (2 * Math.PI * f) / rate);
    mags[g] = Math.hypot(z.re, z.im);
    if (mags[g] > mags[best]) best = g;
  }
  if (mags[best] < 1e-12) return null;

  // 三点抛物线插值（对幅度谱，近似峰值位置）。
  let gPeak = best;
  if (best > 0 && best < SEARCH_GRID - 1) {
    const y0 = mags[best - 1], y1 = mags[best], y2 = mags[best + 1];
    const denom = y0 - 2 * y1 + y2;
    const offset = denom !== 0 ? 0.5 * (y0 - y2) / denom : 0;
    gPeak = best + Math.max(-1, Math.min(1, offset));
  }
  const fPeak = lo + ((hi - lo) * gPeak) / (SEARCH_GRID - 1);
  return { frequency: fPeak, amplitude: mags[best] };
}

// 估计整条右轨在每个分析块上对单一标称导频的响应。
export function detectPilot(pilot, rate, nominal) {
  const block = Math.round(rate * windowSeconds);
  const hop = Math.max(1, Math.round(rate * HOP_SECONDS));
  const rows = [];
  for (let start = 0; start + block <= pilot.length; start += hop) {
    const end = start + block;
    const found = blockFrequency(pilot, start, end, rate, nominal);
    const ratio = found === null ? null : found.frequency / nominal;
    rows.push({
      start,
      end,
      center: (start + end - 1) / 2,
      centerSeconds: (start + end - 1) / 2 / rate,
      amplitude: found === null ? 0 : found.amplitude,
      instant: found === null ? null : found.frequency,
      ratio,
      reliable:
        found !== null &&
        found.amplitude >= MIN_AMPLITUDE &&
        Math.abs(ratio - 1) <= MAX_DEVIATION
    });
  }

  // 稳健化：仅对可靠块做 3 块中值，压制单个离群但保留真实缓变/起伏。
  for (let i = 0; i < rows.length; i++) {
    if (!rows[i].reliable) continue;
    const neigh = [];
    for (let k = Math.max(0, i - 1); k <= Math.min(rows.length - 1, i + 1); k++) {
      if (rows[k].reliable && rows[k].ratio !== null) neigh.push(rows[k].ratio);
    }
    neigh.sort((a, b) => a - b);
    rows[i].ratio = medianSorted(neigh);
  }

  // 不可靠块的网格峰值只是无信号时的搜索边界伪值，不具物理意义，统一清空以免误导核查。
  for (const row of rows) {
    if (!row.reliable) {
      row.instant = null;
      row.ratio = null;
    }
  }

  return { nominal, rate, block, hop, rows };
}

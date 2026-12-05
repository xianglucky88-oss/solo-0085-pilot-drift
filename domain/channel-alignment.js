// 校准片两路脉冲对准。
//
// 约定（重要）：校准片为立体声，tracks[0] 是节目通路（左），tracks[1] 是
// 导频通路（右）。同一物理脉冲在两路文件中的亚帧位置分别为 E_program、
// E_pilot。本模块报告：
//   pilotDelay    = E_pilot - E_program  （>0 表示导频路更晚，即节目轨领先）
//   programShift  = E_program - E_pilot = -pilotDelay
// 应用校速时，导频证据位于导频坐标 r，对应的节目帧坐标为 l = r + programShift。
//
// 对准不靠均匀周期：先用全部跨路脉冲对生成候选时差，再在每个候选时差下做
// 保序 DP 配对（允许任一侧跳过额外/缺失触发），用非等间隔脉冲序列的整体
// 一致性评分；最后对最优配对做逐脉冲互相关亚帧 refine 并取中位数。
// 若两个不同时差得到同样多的对应脉冲且残差同样小，判为 ambiguous，
// 由上层保留未加偏移的现有校速结果并要求重做标定。

import { pulseEvents } from './pulse-events.js';

export const alignmentDefaults = {
  matchToleranceFrames: 1.0,
  minMatches: 4,
  maxSpreadFrames: 0.25,
  tieSpreadFrames: 0.12,
  distinctLagFrames: 1.0,
  refineHalfWindowSeconds: 0.003,
};

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

// 固定候选时差 d（E_pilot - E_program）下的保序配对。
// 返回配对 [[programEvent, pilotEvent], ...] 与残差（相对 d）。
function matchUnderLag(programEvents, pilotEvents, lag, tolerance) {
  const n = programEvents.length;
  const m = pilotEvents.length;
  const dp = Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
  const choice = Array.from({ length: n + 1 }, () => new Int8Array(m + 1));
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= m; j++) {
      if (i === 0 && j === 0) continue;
      let best = -Infinity;
      let action = -1; // 0 跳过节目脉冲，1 跳过导频脉冲，2 配对
      if (i > 0) { best = dp[i - 1][j]; action = 0; }
      if (j > 0 && dp[i][j - 1] > best) { best = dp[i][j - 1]; action = 1; }
      if (i > 0 && j > 0) {
        const residual = pilotEvents[j - 1].time - (programEvents[i - 1].time + lag);
        if (Math.abs(residual) <= tolerance) {
          const candidate = dp[i - 1][j - 1] + 10 - Math.abs(residual) * 2;
          if (candidate > best) { best = candidate; action = 2; }
        }
      }
      dp[i][j] = best;
      choice[i][j] = action;
    }
  }
  const pairs = [];
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    const action = choice[i][j];
    if (action === 2) {
      pairs.push([programEvents[i - 1], pilotEvents[j - 1]]);
      i--;
      j--;
    } else if (action === 0) {
      i--;
    } else {
      j--;
    }
  }
  pairs.reverse();
  const residuals = pairs.map(([program, pilot]) => pilot.time - program.time - lag);
  return { pairs, residuals, score: dp[n][m] };
}

// 对一对已对应脉冲做局部互相关，返回亚帧时差 d = E_pilot - E_program。
function refinePairLag(programSamples, pilotSamples, programTime, pilotTime, rate, halfWindow) {
  const width = Math.max(8, Math.round(rate * halfWindow));
  const centerL = Math.round(programTime);
  const centerR = Math.round(pilotTime);
  const a = new Float64Array(2 * width + 1);
  const b = new Float64Array(2 * width + 1);
  for (let k = -width; k <= width; k++) {
    const il = centerL + k;
    const ir = centerR + k;
    a[k + width] = il >= 0 && il < programSamples.length ? programSamples[il] : 0;
    b[k + width] = ir >= 0 && ir < pilotSamples.length ? pilotSamples[ir] : 0;
  }
  let bestShift = 0;
  let bestCorrelation = -Infinity;
  const correlations = [];
  for (let shift = -8; shift <= 8; shift++) {
    let correlation = 0;
    for (let k = 0; k < a.length; k++) {
      const kb = k + shift;
      if (kb >= 0 && kb < b.length) correlation += a[k] * b[kb];
    }
    correlations.push(correlation);
    if (correlation > bestCorrelation) { bestCorrelation = correlation; bestShift = shift; }
  }
  const index = bestShift + 8;
  let fractional = 0;
  if (index > 0 && index < correlations.length - 1) {
    const y0 = correlations[index - 1];
    const y1 = correlations[index];
    const y2 = correlations[index + 1];
    const denominator = y0 - 2 * y1 + y2;
    if (denominator < 0) {
      const delta = 0.5 * (y0 - y2) / denominator;
      if (Number.isFinite(delta) && Math.abs(delta) <= 1) fractional = delta;
    }
  }
  // 片段中心分别取整到 centerL/centerR：
  // 相关峰 shift 满足 d = (centerR - centerL) + shift + fractional。
  return centerR - centerL + bestShift + fractional;
}

function clusterCandidates(evaluations, separation) {
  const sorted = [...evaluations].sort((a, b) => a.lag - b.lag);
  const clusters = [];
  for (const item of sorted) {
    const cluster = clusters.at(-1);
    if (cluster && Math.abs(item.lag - cluster.lag) <= separation) {
      cluster.items.push(item);
      cluster.lag = median(cluster.items.map(entry => entry.lag));
    } else {
      clusters.push({ lag: item.lag, items: [item] });
    }
  }
  return clusters;
}

export function alignPulseTracks(programSamples, pilotSamples, rate, options = {}) {
  const config = { ...alignmentDefaults, ...options };
  if (!Number.isFinite(rate) || rate <= 0) throw new Error('采样率无效。');
  if (!(programSamples instanceof Float32Array) && !Array.isArray(programSamples)) throw new Error('校准片声道数据无效。');
  if (programSamples.length !== pilotSamples.length) throw new Error('校准片两路长度不一致。');

  const programEvents = pulseEvents(programSamples, rate, options.pulse ?? {});
  const pilotEvents = pulseEvents(pilotSamples, rate, options.pulse ?? {});
  const base = {
    status: 'unresolved',
    leader: 'same',
    pilotDelay: 0,
    programShift: 0,
    leadFrames: 0,
    precision: null,
    pulseCounts: { program: programEvents.length, pilot: pilotEvents.length },
    matches: [],
    candidates: [],
    warning: null,
  };

  if (programEvents.length < 2 || pilotEvents.length < 2) {
    return { ...base, reason: '校准片中至少需要两路各两个脉冲才能对准。' };
  }

  // 候选时差来自所有跨路脉冲对；真实时差附近的候选会得到最多配对。
  const rawCandidates = new Map();
  for (const program of programEvents) {
    for (const pilot of pilotEvents) {
      const lag = pilot.time - program.time;
      const key = lag.toFixed(2);
      if (!rawCandidates.has(key)) rawCandidates.set(key, lag);
    }
  }

  const evaluations = [];
  for (const lag of rawCandidates.values()) {
    const matched = matchUnderLag(programEvents, pilotEvents, lag, config.matchToleranceFrames);
    const count = matched.pairs.length;
    if (count < 2) continue;
    const coarseRms = Math.sqrt(matched.residuals.reduce((sum, value) => sum + value * value, 0) / count);
    evaluations.push({ lag, count, coarseRms, pairs: matched.pairs });
  }
  if (evaluations.length === 0) {
    return { ...base, reason: '校准片两路脉冲没有可对应的序列。' };
  }

  evaluations.sort((a, b) => b.count - a.count || a.coarseRms - b.coarseRms);

  // 只对排名靠前、配对数达到最优的候选做互相关亚帧 refine。
  const bestCount = evaluations[0].count;
  const toRefine = evaluations
    .filter(item => item.count >= Math.max(2, bestCount - 1))
    .slice(0, 10);
  for (const evaluation of toRefine) {
    const refinedLags = evaluation.pairs.map(([program, pilot]) =>
      refinePairLag(programSamples, pilotSamples, program.time, pilot.time, rate, config.refineHalfWindowSeconds));
    const refined = median(refinedLags);
    const spread = Math.sqrt(refinedLags.reduce((sum, value) => sum + (value - refined) ** 2, 0) / refinedLags.length);
    // 用互相关精修值替换粗候选时差：粗事件峰在双极性猝发上可能偏一个瓣，
    // 但逐脉冲原始波形互相关仍能恢复真实亚帧时差。
    evaluation.coarseLag = evaluation.lag;
    evaluation.lag = refined;
    evaluation.refinedLag = refined;
    evaluation.spread = spread;
    evaluation.refinedLags = refinedLags;
  }
  const refinedEvaluations = toRefine
    .filter(item => Number.isFinite(item.refinedLag))
    .sort((a, b) => b.count - a.count || a.spread - b.spread || a.coarseRms - b.coarseRms);
  if (refinedEvaluations.length === 0) {
    return { ...base, reason: '脉冲亚帧精修失败。' };
  }

  const best = refinedEvaluations[0];
  const clusters = clusterCandidates(refinedEvaluations, 0.5);
  const bestCluster = clusters.find(cluster => cluster.items.includes(best)) ?? clusters[0];
  const bestLag = bestCluster.lag;
  const bestSpread = best.spread;

  // 歧义：存在另一个明显不同的时差，配对数相同且残差质量同样好。
  const tied = [];
  for (const cluster of clusters) {
    if (cluster === bestCluster) continue;
    const representative = cluster.items.sort((a, b) => a.spread - b.spread)[0];
    const distinct = Math.abs(cluster.lag - bestLag) >= config.distinctLagFrames;
    const sameCount = representative.count === best.count;
    const quality = representative.spread <= Math.max(config.tieSpreadFrames, bestSpread + 0.05);
    if (distinct && sameCount && quality) tied.push(cluster);
  }
  if (tied.length > 0) {
    const candidates = [bestCluster, ...tied].map(cluster => {
      const representative = cluster.items.sort((a, b) => a.spread - b.spread)[0];
      return {
        pilotDelay: cluster.lag,
        programShift: -cluster.lag,
        count: representative.count,
        precision: representative.spread,
      };
    });
    return {
      ...base,
      status: 'ambiguous',
      pilotDelay: bestLag,
      programShift: -bestLag,
      leadFrames: Math.abs(bestLag),
      precision: bestSpread,
      matches: best.pairs.map(([program, pilot], index) => ({
        programTime: program.time, pilotTime: pilot.time, residual: best.refinedLags[index] - bestLag,
      })),
      candidates,
      warning: '校准片存在两个同样说得通的时差，已保留未加偏移的校速结果，请录音师重做标定。',
      reason: '两个候选时差的脉冲对应数量与残差相当。',
    };
  }

  if (best.count < config.minMatches || bestSpread > config.maxSpreadFrames) {
    return {
      ...base,
      pilotDelay: bestLag,
      programShift: -bestLag,
      leadFrames: Math.abs(bestLag),
      precision: bestSpread,
      candidates: refinedEvaluations.slice(0, 5).map(item => ({ pilotDelay: item.refinedLag, programShift: -item.refinedLag, count: item.count, precision: item.spread })),
      reason: best.count < config.minMatches
        ? `真正对应的脉冲只有 ${best.count} 个，少于 ${config.minMatches} 个，无法可靠标定。`
        : `配对脉冲时差离散过大（${bestSpread.toFixed(3)} 帧），标定不可靠。`,
    };
  }

  const matches = best.pairs.map(([program, pilot], index) => ({
    programTime: program.time,
    pilotTime: pilot.time,
    lag: best.refinedLags[index],
    residual: best.refinedLags[index] - bestLag,
  }));

  return {
    ...base,
    status: 'aligned',
    pilotDelay: bestLag,
    programShift: -bestLag,
    leadFrames: Math.abs(bestLag),
    leader: Math.abs(bestLag) < 1e-6 ? 'same' : bestLag > 0 ? 'program' : 'pilot',
    precision: bestSpread,
    matches,
    candidates: refinedEvaluations.slice(0, 5).map(item => ({ pilotDelay: item.refinedLag, programShift: -item.refinedLag, count: item.count, precision: item.spread })),
  };
}

// 校准片输入与 readWave 的返回同形：{ rate, tracks: [节目通路, 导频通路] }。
export function alignCalibration(calibration, options = {}) {
  const { rate, tracks } = calibration ?? {};
  if (!Array.isArray(tracks) || tracks.length !== 2) {
    throw new Error('校准片必须是双声道 PCM：左为节目通路、右为导频通路。');
  }
  if (tracks[0].length !== tracks[1].length) throw new Error('校准片两路帧数不一致。');
  if (tracks[0].length < rate / 10) throw new Error('校准片至少需要 0.1 秒。');
  return alignPulseTracks(tracks[0], tracks[1], rate, options);
}

// 由标定结果与节目带帧数求两路共同覆盖区（节目帧坐标，可为小数边界）。
// 导频坐标 r ∈ [0, frames-1] 映射到节目坐标 l = r + programShift。
export function commonCoverage(frames, programShift) {
  const shift = Number(programShift) || 0;
  const mappedStart = shift;
  const mappedEnd = frames - 1 + shift;
  const programStart = Math.max(0, mappedStart);
  const programEnd = Math.min(frames - 1, mappedEnd);
  const pilotStart = programStart - shift;
  const pilotEnd = programEnd - shift;
  return {
    programStart,
    programEnd,
    pilotStart,
    pilotEnd,
    headFrames: programStart,
    tailFrames: frames - 1 - programEnd,
    complete: programEnd >= programStart,
  };
}

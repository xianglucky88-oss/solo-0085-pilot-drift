// 失锁间隙的可达时间分析（上层编排）。
//
// 输入沿用校速流水线的观察窗（domain/window-observations.js）：
//   { start, end, center, speed }  speed 为 null 即失锁窗。
// 锚点来自失锁两侧最近的可信（measured）导频窗，含
//   s  标称带位置（秒）  t  导频相位给出的真实时间（秒）  v  实测速度比
// 只有一侧可信时绝不凭空补造另一侧锚点。

import { gapRuns } from './gaps.js';
import {
  validateLimits,
  anchorsCompatible,
  boundedWindow,
  oneSidedForward,
  oneSidedBackward,
  cueInterval,
} from './reachability.js';

const MS = 1000;
const round3 = (value) => Math.round(value * 1000) / 1000;

// 默认真实时间来源：仅在相邻两个可信窗之间按 1/v 梯形积分。
// 跨失锁段时速度未知，不累加（避免凭空给出失锁段内的时间）；该段两侧
// 锚点的绝对时间应由导频相位另行提供。这里把跨段后的可信窗时间标记为
// 相对前一可信锚点的独立计时基准，供单侧分析使用。
export function integrateMeasuredTime(observations, rate) {
  const times = new Array(observations.length).fill(null);
  let t = 0;
  let prev = null;
  for (let i = 0; i < observations.length; i++) {
    const row = observations[i];
    if (row.speed === null) { prev = row; continue; }
    if (prev !== null && prev.speed !== null) {
      const ds = (row.center - prev.center) / rate;
      t += ds / ((row.speed + prev.speed) / 2);
    }
    times[i] = t;
    prev = row;
  }
  return times;
}

function anchorAt(observations, times, rate, index) {
  if (index < 0 || index >= observations.length) return null;
  const row = observations[index];
  if (row.speed === null || times[index] === null) return null;
  return { s: row.center / rate, t: times[index], v: row.speed };
}

function anchorInLimits(anchor, limits) {
  return anchor.v >= limits.vmin - 1e-9 && anchor.v <= limits.vmax + 1e-9;
}

// 计算单个口令位置（秒）的可达时间。
function evaluateCue(position, gap, limits) {
  const { left, right, status } = gap;
  const inside = position >= gap.startS - 1e-12 && position <= gap.endS + 1e-12;

  if (!inside) return null; // 交给调用方按锁定区精确时间处理

  if (status === 'conflict' || (left && !anchorInLimits(left, limits)) ||
      (right && !anchorInLimits(right, limits))) {
    return {
      position, guaranteed: false,
      reason: '界限与两侧证据冲突，无法据此担保',
      nominal: nominalTime(gap, position),
    };
  }

  if (left && right) {
    const window = boundedWindow(left, right, position, limits);
    if (window === null) {
      return {
        position, guaranteed: false,
        reason: '该位置在固定总历时下无可行轨迹',
        nominal: nominalTime(gap, position),
      };
    }
    return {
      position, guaranteed: true, basis: 'two-sided',
      earliestMs: round3(window.earliest * MS),
      latestMs: round3(window.latest * MS),
    };
  }

  const window = left
    ? oneSidedForward(left, position, limits)
    : oneSidedBackward(right, position, limits);
  if (window === null) {
    return {
      position, guaranteed: false,
      reason: '单侧证据仍无法覆盖该位置',
      nominal: nominalTime(gap, position),
    };
  }
  return {
    position, guaranteed: true,
    basis: left ? 'left-only' : 'right-only',
    earliestMs: round3(window.earliest * MS),
    latestMs: round3(window.latest * MS),
  };
}

// 标称速导出的时间：按 v=1 线性放置，仅作回退参考，不具担保效力。
function nominalTime(gap, position) {
  if (gap.left) {
    return round3((gap.left.t + (position - gap.left.s)) * MS);
  }
  if (gap.right) {
    return round3((gap.right.t - (gap.right.s - position)) * MS);
  }
  return round3(position * MS);
}

// 主入口。
//   observations  观察窗数组
//   rate          采样率（Hz）
//   limits        { vmin, vmax, slewPerSecond }
//   options.cues  口令标称位置数组（秒，可选）
//   options.times 可信窗真实时间数组（秒，可选；默认 1/v 积分）
export function analyzeGaps(observations, rate, limits, options = {}) {
  validateLimits(limits);
  const times = options.times ?? integrateMeasuredTime(observations, rate);
  const runs = gapRuns(observations);

  const gaps = runs.map(run => {
    const left = anchorAt(observations, times, rate, run.first - 1);
    const right = anchorAt(observations, times, rate, run.after);
    const startS = observations[run.first].start / rate;
    const endS = observations[run.after - 1].end / rate;
    const gap = {
      first: run.first, after: run.after,
      startS, endS, left, right,
      status: 'ok',
    };

    if (!left && !right) {
      gap.status = 'no-evidence';
      gap.note = '两侧均无可信导频，无法担保任何时间';
    } else if (left && right) {
      if (!anchorInLimits(left, limits) || !anchorInLimits(right, limits) ||
          !anchorsCompatible(left, right, limits)) {
        gap.status = 'conflict';
        gap.note = '速度/变化幅度界限与两侧导频证据冲突，仍可按标称速导出但时间不可担保';
      }
    } else {
      const side = left ? 'left-only' : 'right-only';
      gap.status = side;
      gap.note = left
        ? '只有失锁前侧导频可信，向前给界限，不补造后侧位置'
        : '只有失锁后侧导频可信，向后给界限，不补造前侧位置';
    }
    return gap;
  });

  const cues = (options.cues ?? []).map(position => {
    const gap = gaps.find(g => position >= g.startS - 1e-12 && position <= g.endS + 1e-12);
    if (!gap) {
      return {
        position, guaranteed: true, basis: 'locked',
        earliestMs: round3((timesLookup(observations, times, rate, position)) * MS),
        latestMs: round3((timesLookup(observations, times, rate, position)) * MS),
      };
    }
    const result = evaluateCue(position, gap, limits);
    return result ?? { position, guaranteed: false, reason: '位置不在任何失锁段内' };
  });

  return { limits, gaps, cues };
}

// 锁定区口令：在相邻可信窗之间按 1/v 线性插值真实时间。
function timesLookup(observations, times, rate, position) {
  const frame = position * rate;
  for (let i = 1; i < observations.length; i++) {
    const a = observations[i - 1], b = observations[i];
    if (frame >= a.center && frame <= b.center) {
      const ta = times[i - 1], tb = times[i];
      if (ta === null || tb === null) return position;
      const part = (frame - a.center) / (b.center - a.center);
      return ta + (tb - ta) * part;
    }
  }
  return times.find(v => v !== null) ?? position;
}

// 同一失锁段两个口令的相容间隔核对。
// 返回 { minMs, maxMs, guaranteed }；冲突或证据不足时 guaranteed=false。
export function analyzeCueInterval(analysis, s1, s2) {
  const gap = analysis.gaps.find(
    g => s1 >= g.startS - 1e-12 && s1 <= g.endS + 1e-12 &&
         s2 >= g.startS - 1e-12 && s2 <= g.endS + 1e-12,
  );
  if (!gap) return { guaranteed: false, reason: '两个口令不在同一失锁段内' };
  if (gap.status === 'conflict' || gap.status === 'no-evidence') {
    return { guaranteed: false, reason: gap.note, nominalMs: round3(Math.abs(s2 - s1) * 1000) };
  }
  const interval = cueInterval(gap.left, gap.right, s1, s2, analysis.limits);
  if (interval === null) {
    return { guaranteed: false, reason: '联合可行域为空，无相容轨迹' };
  }
  return {
    guaranteed: true,
    basis: gap.left && gap.right ? 'two-sided' : (gap.left ? 'left-only' : 'right-only'),
    minMs: round3(interval.min * MS),
    maxMs: round3(interval.max * MS),
  };
}

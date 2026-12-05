import { gapRuns } from './gaps.js';

// 允许区间：带速始终为正，且不会把节目音调拉坏。
export const minimumRatio = .8;
export const maximumRatio = 1.2;
// 可靠导频窗口的带速必须保持在实测值附近的这个容差内。
export const measuredTolerance = .045;

// 时基结点与 time-map.js 完全一致：起点、各窗口中心、末帧；结点之间带速线性过渡。
export function knotsOf(track, frames) {
  const knots = [{ input: 0, row: 0 }];
  track.forEach((row, index) => {
    if (row.center > 0 && row.center < frames - 1) knots.push({ input: row.center, row: index });
  });
  knots.push({ input: frames - 1, row: track.length - 1 });
  return knots.map(knot => ({ input: knot.input, row: knot.row, ratio: track[knot.row].ratio }));
}

export function speedAt(knots, input) {
  if (input <= knots[0].input) return knots[0].ratio;
  for (let index = 1; index < knots.length; index++) {
    const left = knots[index - 1], right = knots[index];
    if (input <= right.input) {
      const part = (input - left.input) / (right.input - left.input);
      return left.ratio + (right.ratio - left.ratio) * part;
    }
  }
  return knots.at(-1).ratio;
}

// 三角基函数在 [from,to] 上的积分：该结点带速对这个区间时长的贡献。
// 端点结点只有半边，正好对应 time-map.js 的梯形积分。
function basisIntegral(knots, index, from, to) {
  const position = knots[index].input;
  const left = knots[index - 1]?.input ?? position;
  const right = knots[index + 1]?.input ?? position;
  const rise = position - left, fall = right - position;
  const risingArea = x => {
    const value = Math.max(left, Math.min(position, x));
    return rise > 0 ? (value - left) ** 2 / (2 * rise) : 0;
  };
  const fallingArea = x => {
    const value = Math.max(position, Math.min(right, x));
    return fall > 0 ? (value - position) - (value - position) ** 2 / (2 * fall) : 0;
  };
  return risingArea(to) - risingArea(from) + fallingArea(to) - fallingArea(from);
}

// 同一条时轴上的输出帧数（与 time-map.js 的结点累计结果一致）。
export function durationBetween(track, frames, from, to) {
  if (to <= from) return 0;
  const knots = knotsOf(track, frames);
  return knots.reduce((sum, knot, index) => sum + basisIntegral(knots, index, from, to) * knot.ratio, 0);
}

function boundsOf(row) {
  if (row.mode === 'measured' && row.baseline !== undefined) {
    return [Math.max(minimumRatio, row.baseline - measuredTolerance),
      Math.min(maximumRatio, row.baseline + measuredTolerance)];
  }
  return [minimumRatio, maximumRatio];
}

/**
 * 在锚点约束下调整带速，使输出时轴准确经过每处核对位置。
 * 失锁（标称回退）与桥接窗口可在整个允许区间内吸收误差，是首选；
 * 可靠窗口只在弱窗口容量不足时才让出实测速度的容差分量，
 * 因此累计误差优先落在掉线或证据较弱的段。
 * 允许区间内到不齐时抛出冲突，由调用方保留原来的导频校速结果。
 */
export function alignToAnchors(track, points, frames, tolerance = 1e-6) {
  const rows = track.map(row => ({ ...row, baseline: row.ratio }));
  const segments = [];
  for (let index = 1; index < points.length; index++) {
    const from = points[index - 1], to = points[index];
    if (to.target === null) continue;
    segments.push({ from, to, needed: to.target - from.target });
  }
  if (!segments.length) return rows;

  const derivativesOf = index => {
    const knots = knotsOf(rows, frames);
    const derivative = segments.map(() => 0);
    knots.forEach((knot, slot) => {
      if (knot.row !== index) return;
      segments.forEach((segment, segmentIndex) => {
        derivative[segmentIndex] += basisIntegral(knots, slot, segment.from.input, segment.to.input);
      });
    });
    return derivative;
  };
  const recompute = () => segments.map(segment => segment.needed - durationBetween(rows, frames, segment.from.input, segment.to.input));
  let residual = recompute();
  const settled = () => residual.every(value => Math.abs(value) <= tolerance);
  const applyRow = (index, maxStep = Infinity) => {
    const derivative = derivativesOf(index);
    const square = derivative.reduce((sum, value) => sum + value * value, 0);
    if (square <= 0) return false;
    const slack = residual.reduce((sum, value, slot) => sum + value * derivative[slot], 0);
    if (slack === 0) return false;
    const [floor, ceiling] = boundsOf(rows[index]);
    // 可靠窗口的小步分摊，避免排在前面的窗口先被容差吃满。
    const step = Math.max(-maxStep, Math.min(maxStep, slack / square));
    const next = Math.max(floor, Math.min(ceiling, rows[index].ratio + step));
    if (Math.abs(next - rows[index].ratio) <= 1e-12) return false;
    rows[index] = { ...rows[index], ratio: next };
    residual = recompute();
    return true;
  };
  const solveGroupOnly = weak => {
    const maxStep = weak ? Infinity : measuredTolerance / 8;
    let progress = true;
    for (let pass = 0; pass < 400 && progress && !settled(); pass++) {
      progress = false;
      for (let index = 0; index < rows.length; index++) {
        if ((rows[index].mode !== 'measured') !== weak) continue;
        if (applyRow(index, maxStep)) progress = true;
      }
    }
  };
  const solveGroup = weak => {
    // 弱窗口可以用满整个允许区间；可靠窗口按小步在所有窗口间分摊容差。
    const maxStep = weak ? Infinity : measuredTolerance / 8;
    let progress = true;
    for (let pass = 0; pass < 400 && progress && !settled(); pass++) {
      progress = false;
      for (let index = 0; index < rows.length; index++) {
        if ((rows[index].mode !== 'measured') !== weak) continue;
        if (applyRow(index, maxStep)) progress = true;
      }
    }
  };

  for (let pass = 0; pass < 400 && !settled(); pass++) {
    solveGroup(true);
    if (settled()) return rows;
    solveGroup(false);
  }
  if (settled()) return rows;
  // 弱窗口不够时退回优先生效模式：分别只用弱窗口或只用可靠窗口求解，
  // 任一侧能到齐就接受，避免“先弱后强”互相顶住导致的假冲突。
  const initial = rows.map(row => ({ ...row }));
  const attempt = weak => {
    rows.forEach((row, index) => { rows[index] = { ...initial[index] }; });
    residual = recompute();
    solveGroupOnly(weak);
    return settled() ? rows.map(row => ({ ...row })) : null;
  };
  for (const weak of [true, false]) {
    const solution = attempt(weak);
    if (solution) return solution;
  }
  rows.forEach((row, index) => { rows[index] = { ...initial[index] }; });
  residual = recompute();

  let worst = 0;
  residual.forEach((value, slot) => { if (Math.abs(value) > Math.abs(residual[worst])) worst = slot; });
  const segment = segments[worst];
  const error = new Error(`锚点冲突：${segment.from.label} 与 ${segment.to.label} 之间在允许带速区间内无法同时对齐；已保留原来的导频校速结果。`);
  error.conflict = { first: segment.from.label, second: segment.to.label };
  error.feasible = false;
  error.ratios = rows.map(row => row.ratio);
  throw error;
}

export function completeSpeeds(observations, gapWindows) {
  const track = observations.map(value => ({ ...value, mode: value.speed === null ? 'nominal' : 'measured', ratio: value.speed ?? 1 }));
  for (const gap of gapRuns(observations)) {
    const past = track[gap.first - 1];
    const future = track[gap.after];
    if (!past || !future || gap.after - gap.first > gapWindows) continue;
    for (let i = gap.first; i < gap.after; i++) {
      const part = (track[i].center - past.center) / (future.center - past.center);
      track[i] = { ...track[i], ratio: past.ratio + (future.ratio - past.ratio) * part, mode: 'bridged' };
    }
  }
  return track;
}

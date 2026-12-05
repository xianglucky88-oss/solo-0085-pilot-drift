// 失锁区可达时间分析。
//
// 坐标约定（内部一律用秒）：
//   s   标称带位置（输入帧 / 采样率）
//   τ   校准后的真实节目时间
//   v   局部播放速度比 v = ds/dτ，受 vmin ≤ v ≤ vmax 约束
//   a   速度每秒允许的最大变化幅度，|dv/dτ| ≤ a
// 导频可信窗提供锚点 (s, τ, v)。失锁区内没有实测，只能由动力学界限
// 向前/向后传播可达集，得到任一节目位置真实时间的最早/最晚担保。
//
// 位置域关系：dv/ds = (dv/dτ)/v，因此沿位置推进时
//   v·dv/ds = ±a  =>  v² = v0² ± 2a(s-s0)。

const EPS = 1e-12;
// 时间担保的数值容差（秒）：0.1 毫秒，远小于对外承诺的 1 毫秒精度。
// 仅用于吸收浮点噪声，不放宽任何物理界限。
const TIME_EPS = 1e-4;

export function validateLimits(limits) {
  const { vmin, vmax, slewPerSecond } = limits;
  if (!Number.isFinite(vmin) || !Number.isFinite(vmax) || vmin <= 0 || vmax <= vmin) {
    throw new Error('速度界限须满足 0 < vmin < vmax。');
  }
  if (!Number.isFinite(slewPerSecond) || slewPerSecond <= 0) {
    throw new Error('每秒最大速度变化幅度须为正数。');
  }
}

const capVelocity = (v, { vmin, vmax }) => Math.min(vmax, Math.max(vmin, v));

// --- 单段转移时间（bang-bang 极值控制）---------------------------------

// 从 v0 加速到 v1（v1≥v0，全程尽量加速）的位置增量与耗时。
function accelLeg(v0, v1, a) {
  if (v1 <= v0 + EPS) return { distance: 0, time: 0 };
  const ramp = (v1 - v0) / a;
  return { distance: (v0 + v1) / 2 * ramp, time: ramp };
}
// 从 v0 减速到 v1（v1≤v0）。
function decelLeg(v0, v1, a) {
  if (v1 >= v0 - EPS) return { distance: 0, time: 0 };
  const ramp = (v0 - v1) / a;
  return { distance: (v0 + v1) / 2 * ramp, time: ramp };
}

// 最短转移时间：尽快到达终点速度。
//   v1 ≤ v0：先以 v0 巡航（较快），最后才减速到 v1（恒速时腿长为 0）。
//   v1 > v0：先加速到 v1（必须），越早到 v1 越快；触 vmax 后可在 vmax 巡航。
// 返回 null 表示在界限内无法覆盖该距离。
export function minTransferTime(v0, v1, distance, limits) {
  const { vmax, slewPerSecond: a } = limits;
  if (distance < -EPS) return null;
  if (v1 <= v0 + EPS) {
    const leg = decelLeg(v0, v1, a);
    if (distance + EPS < leg.distance) return null;
    return (distance - leg.distance) / v0 + leg.time;
  }
  const peak = Math.min(vmax, v1);
  const up = accelLeg(v0, peak, a);
  if (distance + EPS < up.distance) return null;
  if (v1 >= vmax - EPS) {
    // 终点速度就在上界：加速到 vmax 后巡航。
    return up.time + (distance - up.distance) / vmax;
  }
  // v1 < vmax：到 v1 后以 v1 巡航（更快地继续加速只会更快，不属于最短）。
  return up.time + (distance - up.distance) / v1;
}

// 最长转移时间：尽量慢地走。
//   v1 ≥ v0：先以 v0 巡航（最慢），最后才加速到 v1（恒速时腿长为 0）。
//   v1 < v0：先减速到 v1（必须），越慢越好；触 vmin 后可在 vmin 巡航。
export function maxTransferTime(v0, v1, distance, limits) {
  const { vmin, slewPerSecond: a } = limits;
  if (distance < -EPS) return null;
  if (v1 >= v0 - EPS) {
    const leg = accelLeg(v0, v1, a);
    if (distance + EPS < leg.distance) return null;
    return (distance - leg.distance) / v0 + leg.time;
  }
  const floor = Math.max(vmin, v1);
  const down = decelLeg(v0, floor, a);
  if (distance + EPS < down.distance) return null;
  if (v1 <= vmin + EPS) {
    return down.time + (distance - down.distance) / vmin;
  }
  return down.time + (distance - down.distance) / v1;
}

// 该转移在速度/变化幅度界限内是否可行。
export function transferFeasible(v0, v1, distance, limits) {
  const tMin = minTransferTime(v0, v1, distance, limits);
  const tMax = maxTransferTime(v0, v1, distance, limits);
  return tMin !== null && tMax !== null && tMax + EPS >= tMin;
}

// --- 给定位置处的可达速度区间 -------------------------------------------

// 从 (s0,v0) 向前（s 增大）传播，位置 s 处可达到的速度区间。
export function forwardReach(s0, v0, s, limits) {
  const distance = s - s0;
  if (distance <= EPS) return { low: v0, high: v0 };
  const { vmin, vmax, slewPerSecond: a } = limits;
  return {
    low: Math.max(vmin, Math.sqrt(Math.max(0, v0 * v0 - 2 * a * distance))),
    high: Math.min(vmax, Math.sqrt(v0 * v0 + 2 * a * distance)),
  };
}

// 从终点锚点 (s1,v1) 向后（s 减小）传播，位置 s 处可相容的速度区间。
export function backwardReach(s1, v1, s, limits) {
  const distance = s1 - s;
  if (distance <= EPS) return { low: v1, high: v1 };
  const { vmin, vmax, slewPerSecond: a } = limits;
  return {
    low: Math.max(vmin, Math.sqrt(Math.max(0, v1 * v1 - 2 * a * distance))),
    high: Math.min(vmax, Math.sqrt(v1 * v1 + 2 * a * distance)),
  };
}

const intersect = (x, y) => ({ low: Math.max(x.low, y.low), high: Math.min(x.high, y.high) });

// 以已知可行点 seed 为内点，找可行速度区间的边界（可行集是单个凸区间）。
//   dir=+1：在 [lo, seed] 上二分最小可行速度；
//   dir=-1：在 [seed, hi] 上二分最大可行速度。
function searchBoundary(lo, hi, seed, feasible, dir) {
  if (dir > 0) {
    if (feasible(lo)) return lo;
    let left = lo, right = seed; // lo 不可行、seed 可行
    for (let i = 0; i < 100; i++) {
      const mid = (left + right) / 2;
      if (feasible(mid)) right = mid;
      else left = mid;
    }
    return right;
  }
  if (feasible(hi)) return hi;
  let left = seed, right = hi; // seed 可行、hi 不可行
  for (let i = 0; i < 100; i++) {
    const mid = (left + right) / 2;
    if (feasible(mid)) left = mid;
    else right = mid;
  }
  return left;
}

// --- 单侧证据：只知道一个锚点时的可达时间 --------------------------------

// 仅由左锚点向前担保的最早/最晚到达时间（秒）。绝不补造右侧实测。
export function oneSidedForward(anchor, s, limits) {
  const distance = s - anchor.s;
  if (distance < -EPS) return null;
  const reach = forwardReach(anchor.s, anchor.v, s, limits);
  let tMin = Infinity, tMax = -Infinity;
  for (const v of unique([reach.low, reach.high])) {
    const lo = minTransferTime(anchor.v, v, distance, limits);
    const hi = maxTransferTime(anchor.v, v, distance, limits);
    if (lo === null || hi === null) continue;
    tMin = Math.min(tMin, lo);
    tMax = Math.max(tMax, hi);
  }
  if (!Number.isFinite(tMin)) return null;
  return { earliest: anchor.t + tMin, latest: anchor.t + tMax };
}

// 仅由右锚点向后担保的最早/最晚到达时间（秒）。
export function oneSidedBackward(anchor, s, limits) {
  const distance = anchor.s - s;
  if (distance < -EPS) return null;
  const reach = backwardReach(anchor.s, anchor.v, s, limits);
  let tMin = Infinity, tMax = -Infinity;
  for (const v of unique([reach.low, reach.high])) {
    const lo = minTransferTime(v, anchor.v, distance, limits);
    const hi = maxTransferTime(v, anchor.v, distance, limits);
    if (lo === null || hi === null) continue;
    tMin = Math.min(tMin, lo);
    tMax = Math.max(tMax, hi);
  }
  if (!Number.isFinite(tMin)) return null;
  // 从右锚点往回走：回程耗时越短，到达 s 的时间越晚；耗时越长则越早。
  return { earliest: anchor.t - tMax, latest: anchor.t - tMin };
}

// --- 双侧证据：两端锚点 + 固定总历时约束 ---------------------------------

// 两端锚点能否在界限内相容：既要动力学上能覆盖该距离，
// 也要锚点给定的总历时 T 落在最短/最长转移时间之间。
export function anchorsCompatible(left, right, limits) {
  const distance = right.s - left.s;
  const T = right.t - left.t;
  if (distance <= EPS) return Math.abs(T) <= TIME_EPS;
  if (T <= EPS) return false;
  const tMin = minTransferTime(left.v, right.v, distance, limits);
  const tMax = maxTransferTime(left.v, right.v, distance, limits);
  if (tMin === null || tMax === null) return false;
  return T + TIME_EPS >= tMin && T <= tMax + TIME_EPS;
}

function spanAt(left, right, s, v, limits) {
  const dL = s - left.s;
  const dR = right.s - s;
  const fMin = minTransferTime(left.v, v, dL, limits);
  const fMax = maxTransferTime(left.v, v, dL, limits);
  const bMin = minTransferTime(v, right.v, dR, limits);
  const bMax = maxTransferTime(v, right.v, dR, limits);
  if (fMin === null || fMax === null || bMin === null || bMax === null) return null;
  return { fMin, fMax, bMin, bMax, low: fMin + bMin, high: fMax + bMax };
}

// 在失锁区内位置 s 处，结合两端锚点与固定总历时 T，求真实时间窗口（秒）。
// 返回 null 表示界限与两侧证据冲突、该点无法据此担保。
export function boundedWindow(left, right, s, limits) {
  const T = right.t - left.t;
  if (s < left.s - EPS || s > right.s + EPS) return null;
  const velocities = intersect(
    forwardReach(left.s, left.v, s, limits),
    backwardReach(right.s, right.v, s, limits),
  );
  if (velocities.high < velocities.low - EPS) return null;

  // 可行速度在速度轴上构成单个（可能退化为点的）区间。用 0.1ms 时间容差
  // 吸收浮点噪声，使本可行的轨迹不会被误判为冲突。
  const tol = TIME_EPS;
  const feasible = (v) => {
    const w = spanAt(left, right, s, v, limits);
    return w !== null && w.low <= T + tol && w.high + tol >= T;
  };
  // 先粗扫描定位一个可行点（可行岛可能很窄且不在区间端点或中点）。
  const SCAN = 64;
  let seed = null;
  for (let i = 0; i <= SCAN; i++) {
    const v = velocities.low + (velocities.high - velocities.low) * i / SCAN;
    if (feasible(v)) { seed = v; break; }
  }
  if (seed === null) return null;
  // 从左端向内二分：找可行区间的最小速度（左侧可能本就可行）。
  const vLow = searchBoundary(velocities.low, velocities.high, seed, feasible, +1);
  // 从可行内点向右侧二分：找可行区间的最大速度。
  const vHigh = searchBoundary(velocities.low, velocities.high, seed, feasible, -1);
  if (vLow === null || vHigh === null || vLow > vHigh + EPS) return null;

  // tF(v) 与 T-tBack(v) 都是分段光滑、导数单调的函数，极值落在可行速度
  // 区间端点或饱和折点上，枚举这些点即可严格包住最早/最晚时间。
  const candidates = unique([
    vLow, vHigh,
    ...kinkVelocities(left, right, s, limits).filter(v => v >= vLow - EPS && v <= vHigh + EPS),
  ]);
  let earliest = Infinity, latest = -Infinity;
  for (const v of candidates) {
    const w = spanAt(left, right, s, v, limits);
    if (w === null || w.low > T + tol || w.high + tol < T) continue;
    earliest = Math.min(earliest, left.t + Math.max(w.fMin, T - w.bMax));
    latest = Math.max(latest, left.t + Math.min(w.fMax, T - w.bMin));
  }
  if (!Number.isFinite(earliest) || !Number.isFinite(latest)) return null;
  // 端点因浮点噪声轻微反转（差在容差内）时，收缩到中点，保证 earliest ≤ latest。
  if (earliest > latest) {
    if (earliest - latest > tol) return null;
    const mid = (earliest + latest) / 2;
    earliest = latest = mid;
  }
  return { earliest, latest };
}

// 转移时间函数的折点速度（加减速刚好不触顶/触底，以及饱和边界）。
function kinkVelocities(left, right, s, limits) {
  const { vmin, vmax, slewPerSecond: a } = limits;
  const dL = s - left.s;
  const dR = right.s - s;
  const raw = [
    vmin, vmax,
    Math.sqrt(Math.max(0, left.v * left.v + 2 * a * dL)),
    Math.sqrt(Math.max(0, left.v * left.v - 2 * a * dL)),
    Math.sqrt(Math.max(0, right.v * right.v + 2 * a * dR)),
    Math.sqrt(Math.max(0, right.v * right.v - 2 * a * dR)),
  ];
  return unique(raw.map(v => capVelocity(v, limits)));
}

function unique(values) {
  const sorted = values.filter(Number.isFinite).sort((x, y) => x - y);
  const out = [];
  for (const v of sorted) if (!out.length || Math.abs(v - out[out.length - 1]) > 1e-10) out.push(v);
  return out;
}

// --- 两个口令的相容间隔（同一失锁段）------------------------------------
//
// 关键约束：两个口令必须来自同一条合规轨迹，不能把各自独立的极端时点相减。
// 因此在联合速度 (v1,v2) 上求极值，并要求整段（左锚→口令1→口令2→右锚）
// 的总历时能等于锚点给定的 T（双侧）或仅满足动力学（单侧）。

const GRID = 120;
function gridVelocities(low, high) {
  if (high < low - EPS) return [];
  if (high - low <= EPS) return [low];
  const out = [];
  for (let i = 0; i <= GRID; i++) out.push(low + (high - low) * i / GRID);
  return out;
}

function jointRanges(left, right, s1, s2, limits) {
  const r1 = intersect(
    forwardReach(left.s, left.v, s1, limits),
    backwardReach(right.s, right.v, s1, limits),
  );
  const r2 = intersect(
    forwardReach(left.s, left.v, s2, limits),
    backwardReach(right.s, right.v, s2, limits),
  );
  return { r1, r2 };
}

// 双侧锚点：两口令时间差 τ2-τ1 的最短/最长（秒），强制总历时 T 闭合。
function cueIntervalBounded(left, right, s1, s2, limits) {
  const T = right.t - left.t;
  const { r1, r2 } = jointRanges(left, right, s1, s2, limits);
  if (r1.high < r1.low - EPS || r2.high < r2.low - EPS) return null;
  const g1 = gridVelocities(r1.low, r1.high);
  const g2 = gridVelocities(r2.low, r2.high);
  let minDelta = Infinity, maxDelta = -Infinity, any = false;
  for (const v1 of g1) {
    for (const v2 of g2) {
      const mid = segment(v1, v2, s2 - s1, limits);
      if (mid === null) continue;
      const pre = segment(left.v, v1, s1 - left.s, limits);
      const post = segment(v2, right.v, right.s - s2, limits);
      if (pre === null || post === null) continue;
      const wholeLow = pre.low + mid.low + post.low;
      const wholeHigh = pre.high + mid.high + post.high;
      if (wholeLow > T + TIME_EPS || wholeHigh + TIME_EPS < T) continue;
      minDelta = Math.min(minDelta, mid.low);
      maxDelta = Math.max(maxDelta, mid.high);
      any = true;
    }
  }
  return any ? { min: minDelta, max: maxDelta } : null;
}

// 单侧锚点：只要求动力学可行，不施加总历时（没有另一边证据，不凭空补）。
function cueIntervalOneSided(anchor, s1, s2, limits, side) {
  const reach1 = side === 'left'
    ? forwardReach(anchor.s, anchor.v, s1, limits)
    : backwardReach(anchor.s, anchor.v, s1, limits);
  const reach2 = side === 'left'
    ? forwardReach(anchor.s, anchor.v, s2, limits)
    : backwardReach(anchor.s, anchor.v, s2, limits);
  const g1 = gridVelocities(reach1.low, reach1.high);
  const g2 = gridVelocities(reach2.low, reach2.high);
  let minDelta = Infinity, maxDelta = -Infinity, any = false;
  for (const v1 of g1) for (const v2 of g2) {
    const mid = segment(v1, v2, s2 - s1, limits);
    if (mid === null) continue;
    if (side === 'left') {
      const pre = segment(anchor.v, v1, s1 - anchor.s, limits);
      if (pre === null) continue;
    } else {
      const post = segment(v2, anchor.v, anchor.s - s2, limits);
      if (post === null) continue;
    }
    minDelta = Math.min(minDelta, mid.low);
    maxDelta = Math.max(maxDelta, mid.high);
    any = true;
  }
  return any ? { min: minDelta, max: maxDelta } : null;
}

function segment(v0, v1, distance, limits) {
  const low = minTransferTime(v0, v1, distance, limits);
  const high = maxTransferTime(v0, v1, distance, limits);
  if (low === null || high === null) return null;
  return { low, high };
}

// 对外入口：left/right 至少给一个；都给时按固定总历时闭合。
export function cueInterval(left, right, s1, s2, limits) {
  if (s2 < s1 - EPS) return null;
  if (Math.abs(s2 - s1) <= EPS) return { min: 0, max: 0 };
  if (left && right) return cueIntervalBounded(left, right, s1, s2, limits);
  if (left) return cueIntervalOneSided(left, s1, s2, limits, 'left');
  if (right) return cueIntervalOneSided(right, s1, s2, limits, 'right');
  return null;
}

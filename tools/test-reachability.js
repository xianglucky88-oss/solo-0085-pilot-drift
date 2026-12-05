// 失锁可达时间分析的数值核对（独立测试，可 node tools/test-reachability.js 运行）。
import assert from 'node:assert/strict';
import {
  minTransferTime, maxTransferTime, transferFeasible,
  forwardReach, backwardReach,
  oneSidedForward, oneSidedBackward,
  boundedWindow, anchorsCompatible, cueInterval,
} from '../domain/reachability.js';
import { analyzeGaps, analyzeCueInterval, integrateMeasuredTime } from '../domain/gap-analysis.js';

const limits = { vmin: 0.9, vmax: 1.1, slewPerSecond: 0.5 };
const near = (actual, expected, tol = 1e-9) => assert.ok(
  Math.abs(actual - expected) <= tol, `期望 ${expected}，实得 ${actual}`);
// 恒速 v=1 的自洽真实时间：可信窗给 center/rate，失锁窗为 null。
function obs_center_times(observations, rate) {
  return observations.map(row => row.speed === null ? null : row.center / rate);
}

// 1) 恒速转移：距离 d、速度 v，耗时 d/v。
near(minTransferTime(1, 1, 1, limits), 1);
near(maxTransferTime(1, 1, 1, limits), 1);
near(minTransferTime(1.1, 1.1, 1.1, limits), 1);
near(maxTransferTime(1.1, 1.1, 1.1, limits), 1);
near(minTransferTime(0.95, 0.95, 0.95, limits), 1);
near(maxTransferTime(0.95, 0.95, 0.95, limits), 1);
near(minTransferTime(1.1, 1.1, 1, limits), 1 / 1.1);
near(maxTransferTime(0.9, 0.9, 0.9, limits), 1);

// 2) 纯加速、不触顶：v0=1 -> v1=1.05，a=0.5。
//    ramp=0.1s, d=(1+1.05)/2*0.1=0.1025。
{
  const d = 0.1025;
  // 最短：立刻加速；最长：尽量晚加速（先以 v0 巡航），在 d 恰好等于腿长时两者重合。
  near(minTransferTime(1, 1.05, d, limits), 0.1);
  near(maxTransferTime(1, 1.05, d, limits), 0.1);
  // 更长距离：最短立刻加速到 v1 后以 v1 巡航；最长先以 v0 巡航、最后才加速。
  near(minTransferTime(1, 1.05, 0.2075, limits), 0.1 + 0.105 / 1.05);
  near(maxTransferTime(1, 1.05, 0.2075, limits), (0.2075 - 0.1025) / 1 + 0.1);
}

// 3) 纯减速、不触底：v0=1 -> v1=0.95，ramp=0.1, d=0.0975。
{
  const d = 0.0975;
  // 最短：尽量晚减速（先以 v0 巡航）；最长：立刻减速；d 恰为腿长时重合。
  near(minTransferTime(1, 0.95, d, limits), 0.1);
  near(maxTransferTime(1, 0.95, d, limits), 0.1);
  // 更长距离：最短先以 v0 巡航、最后才减速；最长立刻减速到 v1 后以 v1 巡航。
  near(minTransferTime(1, 0.95, 0.195, limits), (0.195 - 0.0975) / 1 + 0.1);
  near(maxTransferTime(1, 0.95, 0.195, limits), 0.1 + 0.0975 / 0.95);}

// 4) 触顶巡航：v0=1，足够长距离，最短时间含 vmax=1.1 巡航段。
{
  const d = 0.5;
  // 加速 1->1.1: ramp .2, d=.21；无终点减速（v1=vmax）。
  const t = minTransferTime(1, 1.1, d, limits);
  near(t, 0.2 + (0.5 - 0.21) / 1.1);
}

// 5) 不可达：距离短于一次加减速所需。
assert.equal(minTransferTime(0.9, 1.1, 0.001, limits), null);
assert.equal(transferFeasible(0.9, 1.1, 0.001, limits), false);

// 6) 可达速度区间（位置域 v² 关系）。
{
  const r = forwardReach(0, 1, 0.1, limits);
  near(r.high, Math.sqrt(1 + 2 * 0.5 * 0.1));
  near(r.low, Math.sqrt(1 - 2 * 0.5 * 0.1));
  const sat = forwardReach(0, 1, 1.0, limits);
  near(sat.high, 1.1); // 触顶
  near(sat.low, 0.9);  // 触底
}

// 7) 单侧锚点窗口包含恒速基线，并与独立的前向数值模拟一致。
{
  const anchor = { s: 0, t: 0, v: 1 };
  const w = oneSidedForward(anchor, 0.5, limits);
  // 受 slew 限制，起步不能瞬到 vmax，故最快时间严格慢于 0.5/1.1。
  assert.ok(w.earliest > 0.5 / 1.1);
  assert.ok(w.latest < 0.5 / 0.9);
  // 恒速 v=1 一定可行，0.5s 落在窗口内。
  assert.ok(w.earliest <= 0.5 + 1e-9 && w.latest >= 0.5 - 1e-9);
  assert.ok(w.earliest < w.latest);

  // 独立解析 bang-bang 轨迹交叉验证（直接积分 dv/dτ=±a，精确求到达 0.5 的时间）。
  const analytic = (sign) => {
    const target = sign > 0 ? limits.vmax : limits.vmin;
    const ramp = Math.abs(target - 1) / limits.slewPerSecond;
    const sRamp = (1 + target) / 2 * ramp;
    if (sRamp >= 0.5) {
      // 在加/减速腿内到达：由 v² = v0² ± 2a·s 求末速度，再由 Δv/a 得时间。
      const vEnd = Math.sqrt(Math.max(0, 1 + 2 * sign * limits.slewPerSecond * 0.5));
      return Math.abs(vEnd - 1) / limits.slewPerSecond;
    }
    return ramp + (0.5 - sRamp) / target;
  };
  near(w.earliest, analytic(+1), 1e-9);
  near(w.latest, analytic(-1), 1e-9);

  // 右锚 (1,1) 向后：与“从 0 出发走 0.5”几何对称（距离同为 0.5、初速 1），
  // 故回程耗时区间相同，到达时间 = 1 - 回程耗时，端点交叉配对。
  const back = oneSidedBackward({ s: 1, t: 1, v: 1 }, 0.5, limits);
  near(back.earliest, 1 - w.latest, 1e-9);
  near(back.latest, 1 - w.earliest, 1e-9);
  assert.ok(back.earliest < back.latest);
}

// 8) 双侧锚点 + 固定总历时：构造一条真实合规轨迹，窗口必须覆盖其真实时间。
//    左 (0,0,1)，右 (1, T, 1)，T 取恒速 1s（必可行）。
{
  const left = { s: 0, t: 0, v: 1 };
  const right = { s: 1, t: 1, v: 1 };
  assert.ok(anchorsCompatible(left, right, limits));
  for (const s of [0.25, 0.5, 0.75]) {
    const w = boundedWindow(left, right, s, limits);
    assert.ok(w, `s=${s} 应有窗口`);
    // 恒速轨迹在 s 处的真实时间就是 s。
    assert.ok(w.earliest <= s + 1e-9 && w.latest >= s - 1e-9,
      `s=${s} 恒速时间未被窗口覆盖: ${JSON.stringify(w)}`);
    assert.ok(w.earliest >= 0 - 1e-9 && w.latest <= 1 + 1e-9);
  }
  // 端点收敛到锚点。
  near(boundedWindow(left, right, 0, limits).earliest, 0);
  near(boundedWindow(left, right, 1, limits).latest, 1);
}

// 9) 冲突：固定总历时短到任何合规轨迹都做不到（要求平均速度 > vmax）。
{
  const left = { s: 0, t: 0, v: 1 };
  const right = { s: 1, t: 0.5, v: 1 }; // 名义平均速度 2，超界
  assert.equal(anchorsCompatible(left, right, limits), false);
  assert.equal(boundedWindow(left, right, 0.5, limits), null);
}

// 10) 两口令相容间隔：不超过各自窗口宽度，且恒速轨迹间隔 s2-s1 被覆盖。
{
  const left = { s: 0, t: 0, v: 1 };
  const right = { s: 1, t: 1, v: 1 };
  const iv = cueInterval(left, right, 0.3, 0.7, limits);
  assert.ok(iv);
  assert.ok(iv.min <= 0.4 + 1e-9 && iv.max >= 0.4 - 1e-9);
  // 间隔不可能为负，也不可能超过整段历时。
  assert.ok(iv.min >= 0 && iv.max <= 1 + 1e-9);
  // 不相容极端相减会低估下界；联合优化的下界应 >= 独立窗口之差。
  const w1 = boundedWindow(left, right, 0.3, limits);
  const w2 = boundedWindow(left, right, 0.7, limits);
  const naiveMin = (w1.earliest - w2.latest); // 故意的错误算法（负相关）
  assert.ok(iv.min >= naiveMin - 1e-9);
}

// 11) 单侧两口令：只有左锚点，间隔仍由动力学联合给出。
{
  const left = { s: 0, t: 0, v: 1 };
  const iv = cueInterval(left, null, 0.2, 0.6, limits);
  assert.ok(iv);
  const d = 0.4;
  // 恒速 v=1 的间隔 d 必须被覆盖；受 slew 限制，间隔严格宽于瞬时理想界。
  assert.ok(iv.min <= d + 1e-9 && iv.max >= d - 1e-9);
  assert.ok(iv.min > d / 1.1 && iv.max < d / 0.9);
  // 解析核对：最慢间隔取 v1=v2=0.9（在 s=.2 已可达 0.9），耗时 d/0.9。
  near(iv.max, d / 0.9, 1e-9);
  // 最快间隔：s=.2 处最高速度 sqrt(1+2a·.2)，再尽量加速，下界为正且合理。
  assert.ok(iv.min >= 0 && iv.min < d);
}

// 12) 端到端：合成观察窗，含一个双侧失锁段与一个边界单侧失锁段。
{
  const rate = 1000;
  const mk = (center, speed) => ({
    start: center - 40, end: center + 40, center, speed, periods: speed ? 10 : 0,
  });
  // 窗中心每 100 帧（0.1s）。索引 3、4 失锁（双侧），末窗 9 失锁（只有左侧）。
  const observations = [];
  for (let i = 0; i < 10; i++) {
    const speed = (i === 3 || i === 4 || i === 9) ? null : 1;
    observations.push(mk(i * 100, speed));
  }
  // 双侧失锁段的锚点绝对时间须由导频相位给出；这里用恒速 v=1 的自洽时间。
  const times = obs_center_times(observations, rate);
  const analysis = analyzeGaps(observations, rate, limits, {
    times,
    cues: [0.32, 0.4, 0.9],
  });
  assert.equal(analysis.gaps.length, 2);
  const [mid, tail] = analysis.gaps;
  assert.equal(mid.status, 'ok');
  assert.ok(mid.left && mid.right);
  assert.equal(tail.status, 'left-only');
  assert.ok(tail.left && !tail.right);

  const [c1, c2, c3] = analysis.cues;
  assert.equal(c1.guaranteed, true);
  assert.equal(c1.basis, 'two-sided');
  assert.ok(c1.earliestMs <= c1.latestMs);
  assert.equal(c3.basis, 'left-only');
  assert.equal(c3.guaranteed, true);

  // 同段两口令间隔核对（两者都在中间失锁段 0.26–0.44 内）。
  const iv = analyzeCueInterval(analysis, 0.32, 0.4);
  assert.equal(iv.guaranteed, true);
  assert.ok(iv.minMs <= iv.maxMs);
  // 不同段 / 越界。
  assert.equal(analyzeCueInterval(analysis, 0.32, 0.9).guaranteed, false);
}

// 13) 端到端冲突：锚点速度超出给定界限 -> 标记不可担保，仍给标称回退。
{
  const rate = 1000;
  const mk = (center, speed) => ({
    start: center - 40, end: center + 40, center, speed, periods: speed ? 10 : 0,
  });
  const observations = [mk(0, 1.2), mk(100, null), mk(200, 1.0)];
  const tight = { vmin: 0.95, vmax: 1.05, slewPerSecond: 0.5 };
  const analysis = analyzeGaps(observations, rate, tight, { cues: [0.1] });
  assert.equal(analysis.gaps[0].status, 'conflict');
  const cue = analysis.cues[0];
  assert.equal(cue.guaranteed, false);
  assert.ok('nominal' in cue);
}

// 14) 毫秒误差：窗口宽度为正且数值稳定，重复调用一致。
{
  const left = { s: 0, t: 0, v: 1.02 };
  const right = { s: 2, t: 1.96, v: 0.98 };
  const w = boundedWindow(left, right, 1.0, limits);
  assert.ok(w && w.earliest < w.latest);
  const w2 = boundedWindow(left, right, 1.0, limits);
  near(w.earliest, w2.earliest, 1e-12);
}

console.log('reachability 测试全部通过 ✓');

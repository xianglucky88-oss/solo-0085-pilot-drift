// 双导频换频校速的规则验证套件。用合成带已知 ground truth 逐条核对用户要求：
//   1. 全程可试听：输出 WAV 有限、覆盖整条时轴、时长与积分一致
//   2. 换频前后各按自身标称频率解释周期
//   3. 重叠（串音）段只计时一次，不重复
//   4. 无法区分频源的区域留待回退（nominal），且明确标出
//   5. 时轴只走一遍：anchor 输出坐标严格单调
//   6. 换频本身不造成速度跳变：换频点附近 ratioApplied 连续
//   7. 换频区外的真实带速变化被保留：实测值贴合真值
//   8. 短失锁在同源两端实测下被桥接
//   9. 导出可查询频源分段与失判位置

import assert from 'node:assert/strict';
import { exampleDualPilot } from '../domain/dual-pilot-sample.js';
import { calibrateDual } from '../domain/calibration-dual.js';
import { describeDualCalibration } from '../domain/dual-report.js';
import { smoothFallback } from '../domain/fallback-continuity.js';
import { writeWave } from '../domain/wave-write.js';
import { readWave } from '../domain/wave-read.js';

const demo = exampleDualPilot();
const { pilotA, pilotB, switchWindow, trueSwitch, crosstalk, dropouts, speedAt } = demo.truth;
const result = calibrateDual({ rate: demo.rate, tracks: demo.tracks }, pilotA, pilotB, switchWindow);
const report = describeDualCalibration(result);
const rate = demo.rate;

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

console.log('双导频换频校速规则验证：');

check('1. 全程可试听：单声道 WAV 有限且帧数与积分时轴一致', () => {
  const wave = readWave(writeWave(result.rate, [result.samples]));
  assert.equal(wave.tracks.length, 1);
  assert.equal(wave.tracks[0].length, result.samples.length);
  assert.equal(result.samples.length, Math.floor(result.anchors.at(-1).output) + 1);
  assert.ok(result.samples.every(Number.isFinite));
  assert.ok(result.samples.length > demo.tracks[0].length); // 整体偏快 -> 输出更长
});

check('2a. 换频区间之前的可靠块按标称 A 解释', () => {
  const before = result.labeled.filter(r =>
    r.centerSeconds < switchWindow[0] - 0.3 && r.mode === 'measured');
  assert.ok(before.length > 10);
  assert.ok(before.every(r => r.source === 'A'));
});

check('2b. 换频区间之后的可靠块按标称 B 解释', () => {
  const after = result.labeled.filter(r =>
    r.centerSeconds > switchWindow[1] + 0.3 && r.mode === 'measured');
  assert.ok(after.length > 10);
  assert.ok(after.every(r => r.source === 'B'));
});

check('2c. 每块的标称频率可回溯到 A/B 之一，fused 块明确记录双频融合', () => {
  for (const seg of report.segments) {
    if (seg.source === 'A') assert.equal(seg.nominalHz, pilotA);
    if (seg.source === 'B') assert.equal(seg.nominalHz, pilotB);
    if (seg.source === 'fused') assert.equal(seg.nominalHz, null);
  }
  assert.ok(report.bySource.blocksFused > 0);
});

check('3. 串音重叠段两导频同时存在，但每块只产出一条融合带速（不重复计时）', () => {
  const overlap = result.labeled.filter(r =>
    r.centerSeconds >= crosstalk[0] && r.centerSeconds < crosstalk[1]);
  const dual = overlap.filter(r => r.confidence === 'dual');
  assert.ok(dual.length > 0);
  // 每个分析块在 track 中恰好一行，融合后只有一个 ratio -> 天然不重复
  assert.equal(overlap.length, new Set(overlap.map(r => r.index)).size);
  // 融合权重落在 [0,1]
  assert.ok(dual.every(r => r.weightA >= 0 && r.weightA <= 1));
});

check('4a. 换频区内双盲失锁段被标为 nominal 回退并出现在失判清单', () => {
  const blind = result.labeled.filter(r => r.mode === 'nominal' && r.inSwitchWindow);
  assert.ok(blind.length > 0);
  const [blindDrop] = dropouts.filter(d => d[0] > switchWindow[0] && d[1] < switchWindow[1]);
  assert.ok(blind.some(r => r.centerSeconds >= blindDrop[0] && r.centerSeconds < blindDrop[1]));
  assert.ok(report.unresolvedRegions.some(u => u.reason.includes('双导频均失锁')));
});

check('4b. 失判清单给出时间范围、样帧与原因', () => {
  for (const u of report.unresolvedRegions) {
    assert.ok(u.startSeconds < u.endSeconds);
    assert.ok(typeof u.reason === 'string' && u.reason.length > 0);
    assert.ok(Number.isInteger(u.startSample) && Number.isInteger(u.endSample));
  }
});

check('5. 时轴只走一遍：anchor 输出坐标严格单调且端点可反算', () => {
  const a = result.anchors;
  for (let i = 1; i < a.length; i++) assert.ok(a[i].output > a[i - 1].output);
  assert.equal(a[0].output, 0);
  assert.equal(a.at(-1).input, demo.tracks[0].length - 1);
});

check('6a. 换频本身不造成速度跳变：真实换频点附近 ratioApplied 逐块连续', () => {
  const t = result.track;
  const near = t.filter(r => Math.abs(r.centerSeconds - trueSwitch) <= 0.3);
  for (let i = 1; i < near.length; i++) {
    assert.ok(Math.abs(near[i].ratio - near[i - 1].ratio) < 0.02,
      `换频点附近出现跳变: ${near[i - 1].ratio} -> ${near[i].ratio}`);
  }
});

check('6b. 连续化后整条带速轨无超过 2% 的逐块跳变（回退边界也平滑）', () => {
  for (let i = 1; i < result.track.length; i++) {
    assert.ok(Math.abs(result.track[i].ratio - result.track[i - 1].ratio) < 0.02);
  }
});

check('6c. 回退段保留 nominal 标记，但时轴用连续化值（诚实且无跳变）', () => {
  const nominalIdx = result.labeled
    .map((r, i) => (r.mode === 'nominal' ? i : -1))
    .filter(i => i >= 0);
  assert.ok(nominalIdx.length > 0);
  for (const i of nominalIdx) {
    assert.equal(result.track[i].mode, 'nominal'); // 标记不被掩盖
    assert.ok(['hold', 'hold-and-ramp'].includes(result.track[i].continuity));
    assert.ok(Number.isFinite(result.track[i].ratio));
  }
});

check('7. 换频区外真实带速变化被保留：实测 ratio 贴合真值（RMSE < 1%）', () => {
  const outside = result.labeled.filter(r =>
    r.mode === 'measured' && !r.inSwitchWindow);
  assert.ok(outside.length > 50);
  let se = 0;
  for (const r of outside) {
    const truth = speedAt(r.centerSeconds);
    se += (r.ratio - truth) ** 2;
  }
  const rmse = Math.sqrt(se / outside.length);
  assert.ok(rmse < 0.01, `RMSE=${rmse}`);
});

check('8. 换频区外短失锁在同源两端实测下被桥接', () => {
  const [outerDrop] = dropouts.filter(d => d[0] < switchWindow[0]);
  const bridged = result.labeled.filter(r =>
    r.mode === 'bridged' &&
    r.centerSeconds >= outerDrop[0] && r.centerSeconds < outerDrop[1]);
  assert.ok(bridged.length > 0);
  assert.ok(bridged.every(r => r.source === 'A'));
});

check('9. 报告分段覆盖整条时轴且时间相接、无重叠', () => {
  const segs = report.segments;
  const tol = report.blockHopSeconds + 1e-6; // 相邻块起点相距一个步长
  for (let i = 1; i < segs.length; i++) {
    assert.ok(Math.abs(segs[i].startSeconds - segs[i - 1].endSeconds) <= tol);
  }
  const covered = segs.reduce((s, x) => s + x.blocks, 0);
  assert.equal(covered, report.counts.total);
});

check('10. 连续化函数纯函数：不修改输入轨', () => {
  const snapshot = result.labeled.map(r => r.ratio);
  smoothFallback(result.labeled);
  assert.deepEqual(result.labeled.map(r => r.ratio), snapshot);
});

check('11. 无任何可靠导频时拒绝校准', () => {
  const silent = { rate, tracks: [new Float32Array(rate), new Float32Array(rate)] };
  assert.throws(() => calibrateDual(silent, pilotA, pilotB, [0.2, 0.8]), /可靠/);
});

check('12. 非法换频区间与相同标称频率被拒绝', () => {
  const input = { rate, tracks: demo.tracks };
  assert.throws(() => calibrateDual(input, pilotA, pilotA, switchWindow));
  assert.throws(() => calibrateDual(input, pilotA, pilotB, [6, 4]));
});

console.log(`\n全部 ${passed} 项验证通过。`);

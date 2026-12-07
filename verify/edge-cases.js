// 边界场景：现场记录的换频区间给得偏宽 / 偏窄 / 不含真实换频点时，系统仍须稳健，
// 且绝不因为参数偏差而崩溃或产出非有限样值；失判区如实扩大，连续化保证可试听。
import assert from 'node:assert/strict';
import { exampleDualPilot } from '../domain/dual-pilot-sample.js';
import { calibrateDual } from '../domain/calibration-dual.js';
import { describeDualCalibration } from '../domain/dual-report.js';

const demo = exampleDualPilot();
const { pilotA, pilotB } = demo.truth;
const input = { rate: demo.rate, tracks: demo.tracks };
const duration = demo.truth.seconds;

function run(win) {
  const result = calibrateDual(input, pilotA, pilotB, win);
  const report = describeDualCalibration(result);
  assert.ok(result.samples.every(Number.isFinite));
  assert.ok(result.anchors.every((a, i) => !i || a.output > result.anchors[i - 1].output));
  return report;
}

console.log('换频区间边界场景：');

// 1. 区间偏宽（覆盖大半个录音）：大量块进入融合/单频判定，但仍全程可解
const wide = run([1.0, 9.0]);
console.log(`  偏宽区间 [1,9]: measured=${wide.counts.measured} nominal=${wide.counts.nominal} fused=${wide.bySource.blocksFused}`);
assert.ok(wide.counts.measured + wide.counts.bridged > 0);

// 2. 区间偏窄（远小于真实串音区）：仍能给出结果，区间外按单侧导频解释
const narrow = run([4.9, 5.1]);
console.log(`  偏窄区间 [4.9,5.1]: measured=${narrow.counts.measured} nominal=${narrow.counts.nominal}`);
assert.ok(narrow.counts.measured > 0);

// 3. 区间贴着录音起点
const atStart = run([0, 1.0]);
console.log(`  贴起点 [0,1]: measured=${atStart.counts.measured} nominal=${atStart.counts.nominal}`);
assert.ok(atStart.counts.measured > 0);

// 4. 区间贴着录音终点
const atEnd = run([duration - 1, duration]);
console.log(`  贴终点 [9,10]: measured=${atEnd.counts.measured} nominal=${atEnd.counts.nominal}`);
assert.ok(atEnd.counts.measured > 0);

// 5. 非法区间被拒绝
assert.throws(() => calibrateDual(input, pilotA, pilotB, [-1, 5]));
assert.throws(() => calibrateDual(input, pilotA, pilotB, [0, duration + 1]));
assert.throws(() => calibrateDual(input, pilotA, pilotB, [5, 5]));

// 6. 不同采样率下检测器仍工作（构造 48kHz 短带）
{
  const rate = 48000;
  const frames = rate * 2;
  const guide = new Float32Array(frames);
  const prog = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    const t = i / rate;
    const which = t < 1 ? pilotA : pilotB;
    guide[i] = 0.6 * Math.sin(2 * Math.PI * which * 1.02 * t);
    prog[i] = 0.3 * Math.sin(2 * Math.PI * 200 * t);
  }
  const r48 = calibrateDual({ rate, tracks: [prog, guide] }, pilotA, pilotB, [0.8, 1.2]);
  assert.ok(r48.samples.every(Number.isFinite));
  const rep48 = describeDualCalibration(r48);
  console.log(`  48kHz 录音: measured=${rep48.counts.measured} 段数=${rep48.segments.length}`);
  assert.ok(rep48.counts.measured > 0);
}

console.log('\n全部边界场景通过。');

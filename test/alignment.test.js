import { test } from 'node:test';
import assert from 'node:assert/strict';

import { pulseEvents } from '../domain/pulse-events.js';
import { alignCalibration, commonCoverage } from '../domain/channel-alignment.js';
import { calibrate } from '../domain/calibration.js';
import { calibrateWithCalibration, alignmentSummary } from '../domain/aligned-calibration.js';
import { renderCalibrationRange, renderAnchorRange } from '../domain/segment-render.js';
import { outputFrameRange, programToOutput } from '../domain/aligned-time-map.js';
import {
  pulseCalibrationExample,
  ambiguousCalibrationExample,
  programReelExample,
  locateImpulse,
} from '../domain/pulse-calibration.js';
import { example, exampleTone } from '../domain/pilot-sample.js';
import { writeWave } from '../domain/wave-write.js';
import { readWave } from '../domain/wave-read.js';
import { crossings } from '../domain/crossings.js';
import { periods } from '../domain/periods.js';
import { observePilot } from '../domain/pilot-track.js';
import { completeSpeeds } from '../domain/speed-track.js';
import { timeMap } from '../domain/time-map.js';
import { resample } from '../domain/resample.js';

const TONE = 400;

function assertSamplesEqual(actual, expected, message) {
  assert.equal(actual.length, expected.length, `${message}：长度不一致`);
  for (let i = 0; i < expected.length; i++) {
    assert.equal(actual[i], expected[i], `${message}：第 ${i} 样值不一致`);
  }
}

test('脉冲事件提取：不同波形与音量下每个脉冲恰好一个事件', () => {
  for (const shape of ['blip', 'gauss', 'click']) {
    for (const [programGain, pilotGain] of [[0.9, 0.18], [1, 0.03], [0.2, 0.9]]) {
      const cal = pulseCalibrationExample({ shape, programGain, pilotGain, extra: null });
      const left = pulseEvents(cal.tracks[0], cal.rate);
      const right = pulseEvents(cal.tracks[1], cal.rate);
      assert.equal(left.length, 13, `${shape} 节目路事件数`);
      assert.equal(right.length, 13, `${shape} 导频路事件数`);
      for (const event of [...left, ...right]) assert.ok(Number.isFinite(event.time));
    }
  }
});

test('校准片找出领先一路与亚帧时差（矩阵，含半帧对照）', () => {
  const matrix = [];
  for (const rate of [16000, 48000]) {
    for (const shift of [-0.5, 0.5, 0.37, -12.7]) {
      for (const shape of ['blip', 'gauss', 'click']) {
        matrix.push({ rate, shift, shape });
      }
    }
  }
  for (const { rate, shift, shape } of matrix) {
    const cal = pulseCalibrationExample({
      rate, programShift: shift, shape,
      programGain: 0.9, pilotGain: 0.18,
      extra: { channel: 'pilot', afterIndex: 5, fraction: 0.4 },
    });
    const alignment = alignCalibration(cal);
    assert.equal(alignment.status, 'aligned', `${rate}/${shift}/${shape} 应对准：${alignment.reason}`);
    const tolerance = shape === 'click' ? 0.6 : 0.1;
    assert.ok(
      Math.abs(alignment.programShift - shift) < tolerance,
      `${rate}/${shift}/${shape} 时差误差 ${alignment.programShift - shift} 超出 ${tolerance} 帧`,
    );
    if (Math.abs(shift) >= 0.5) {
      const expectedLeader = shift < 0 ? 'program' : 'pilot';
      assert.equal(alignment.leader, expectedLeader, `${rate}/${shift}/${shape} 领先通道`);
      assert.ok(alignment.precision < 0.1, '配对残差应很小');
    }
  }
});

test('节目轨先到半帧的对照：s=-0.5 判为节目领先且误差远小于一帧', () => {
  const cal = pulseCalibrationExample({ programShift: -0.5, extra: { channel: 'pilot', afterIndex: 5, fraction: 0.4 } });
  const alignment = alignCalibration(cal);
  assert.equal(alignment.status, 'aligned');
  assert.equal(alignment.leader, 'program');
  assert.ok(Math.abs(alignment.programShift - (-0.5)) < 0.05);
  assert.ok(Math.abs(alignment.pilotDelay - 0.5) < 0.05);
  const summary = alignmentSummary(alignment, 16000);
  assert.match(summary.leaderText, /节目轨/);
  assert.ok(Math.abs(summary.leadMilliseconds - 0.03125) < 1e-6);
});

test('一路多录一次触发时，凭非等间隔脉冲仍正确对准', () => {
  for (const channel of ['pilot', 'program']) {
    const shift = channel === 'pilot' ? -5.25 : 4.75;
    const cal = pulseCalibrationExample({
      programShift: shift,
      extra: { channel, afterIndex: 5, fraction: 0.4 },
    });
    const alignment = alignCalibration(cal);
    assert.equal(alignment.status, 'aligned', alignment.reason);
    assert.ok(Math.abs(alignment.programShift - shift) < 0.1);
    assert.equal(alignment.pulseCounts[channel], 14, '多录一路应有 14 个脉冲事件');
    assert.equal(alignment.pulseCounts[channel === 'pilot' ? 'program' : 'pilot'], 13);
    assert.ok(alignment.matches.length >= 13, '真正对应的脉冲应全部配上');
    // 多录的触发不应进入配对残差序列的主对应。
    assert.ok(alignment.matches.every(match => Number.isFinite(match.residual)));
  }
});

test('两个时差同样说得通时保留现有校速结果并要求重做标定', () => {
  const cal = ambiguousCalibrationExample({ programShift: 0.5 });
  const alignment = alignCalibration(cal);
  assert.equal(alignment.status, 'ambiguous');
  assert.ok(alignment.candidates.length >= 2);
  const lags = alignment.candidates.map(candidate => candidate.pilotDelay).sort((a, b) => a - b);
  assert.ok(Math.abs(lags[0] - lags.at(-1)) > 500, '两个候选应是明显不同的时差');
  assert.match(alignment.warning, /重做标定/);

  const program = programReelExample({ seconds: 1.5, programShift: 0.5 });
  const withCalibration = calibrateWithCalibration(program, cal, TONE, 0);
  const plain = calibrate(program, TONE, 0);
  assert.equal(withCalibration.appliedShift, 0);
  assert.match(withCalibration.warning, /重做标定/);
  assertSamplesEqual(withCalibration.samples, plain.samples, '歧义回退必须与现有校速结果逐样一致');
});

test('片段渲染与全长导出的相同样帧逐样一致', () => {
  const shift = -55;
  const cal = pulseCalibrationExample({ programShift: shift });
  const program = programReelExample({ seconds: 3, programShift: shift, changeFrame: 400 });
  const result = calibrateWithCalibration(program, cal, TONE, 3);
  assert.equal(result.alignment.status, 'aligned');
  assert.ok(Math.abs(result.appliedShift - shift) < 0.1);

  // 共同覆盖区内的一段节目区间（1.0s–1.7s）。
  const range = outputFrameRange(result.segments, 16000 * 1.0, 16000 * 1.7, result.samples.length);
  const segment = renderCalibrationRange(result, range.start, range.end);
  assert.equal(segment.length, range.end - range.start);
  assertSamplesEqual(segment, result.samples.subarray(range.start, range.end), '覆盖区内片段');

  // 任意输出帧区间（含非锚点整数、靠近结尾）都与全长切片一致。
  const arbitrary = [
    { start: Math.floor(result.samples.length * 0.37), end: Math.floor(result.samples.length * 0.37) + 123 },
    { start: 0, end: 64 },
    { start: result.samples.length - 200, end: result.samples.length },
  ];
  for (const { start, end } of arbitrary) {
    const part = renderCalibrationRange(result, start, end);
    assertSamplesEqual(part, result.samples.subarray(start, end), `任意区间 ${start}-${end}`);
  }
});

test('旧锚点时基的区间渲染同样与全长 resample 一致', () => {
  const source = example(false);
  const result = calibrate(source, exampleTone, 0);
  const start = 12345;
  const end = 13000;
  const part = renderCalibrationRange(result, start, end);
  assertSamplesEqual(part, result.samples.subarray(start, end), '旧路径片段');
  const direct = renderAnchorRange(source.tracks[0], result.anchors, start, end);
  assertSamplesEqual(direct, result.samples.subarray(start, end), 'renderAnchorRange');
});

test('节目边段找不到导频对应时按标称速播放', () => {
  // 节目路更晚（s>0）：节目头部是无导频对应的边段。
  const lateProgram = programReelExample({ seconds: 2, programShift: 2000, markerKind: 'impulse', tones: false });
  const headResult = calibrate(lateProgram, TONE, 0, { programShift: 2000 });
  assert.ok(headResult.coverage.headFrames > 1999);
  assert.equal(headResult.coverage.tailFrames, 0);
  assert.equal(headResult.segments[0].l0, 0);
  assert.ok(Math.abs(headResult.segments[0].l1 - 2000) < 1e-9);
  assert.equal(headResult.segments[0].ratio0, 1);
  assert.equal(headResult.segments[0].ratio1, 1);
  assert.ok(headResult.samples.every(Number.isFinite));

  // 导频路更晚（s<0）：节目尾部是标称边段。
  const earlyProgram = programReelExample({ seconds: 2, programShift: -2000, markerKind: 'impulse', tones: false });
  const tailResult = calibrate(earlyProgram, TONE, 0, { programShift: -2000 });
  assert.ok(tailResult.coverage.tailFrames > 1999);
  assert.equal(tailResult.coverage.headFrames, 0);
  const last = tailResult.segments.at(-1);
  assert.equal(last.ratio0, 1);
  assert.equal(last.ratio1, 1);
  assert.ok(Math.abs(last.l1 - (earlyProgram.tracks[0].length - 1)) < 1e-9);
  assert.ok(tailResult.samples.every(Number.isFinite));

  const coverage = commonCoverage(32000, -0.5);
  assert.ok(Math.abs(coverage.programEnd - (31999 - 0.5)) < 1e-9);
  assert.ok(Math.abs(coverage.pilotStart - 0.5) < 1e-9);
});

test('跨过共同覆盖起点但在原导频里完整的周期仍被使用，且附近变速正确对齐', () => {
  const shift = -55; // 共同覆盖的导频侧起点 rLo = 55
  const program = programReelExample({
    rate: 16000, seconds: 3, programShift: shift,
    changeFrame: 400, markerNominalFrame: 1200,
  });
  const coverage = commonCoverage(program.tracks[1].length, shift);
  assert.ok(Math.abs(coverage.pilotStart - 55) < 1e-9);

  const edges = crossings(program.tracks[1]);
  let straddling = null;
  for (let i = 1; i < edges.length; i++) {
    if (edges[i - 1] < coverage.pilotStart && edges[i] > coverage.pilotStart) {
      straddling = { first: edges[i - 1], second: edges[i] };
      break;
    }
  }
  assert.ok(straddling, '应存在跨过覆盖起点的周期');
  assert.ok(straddling.first >= 0 && straddling.second < program.tracks[1].length, '周期在原导频中完整记录');
  const periodList = periods(edges, 16000 / TONE);
  const used = periodList.some(p => p.mid > straddling.first && p.mid < straddling.second);
  assert.ok(used, '该完整周期应产生周期观测');

  const rows = observePilot(program.tracks[1], 16000, TONE);
  assert.ok(rows[0].periods >= 30, '起点附近窗口应包含该周期所在的大量周期');

  const cal = pulseCalibrationExample({ programShift: shift });
  const estimated = calibrateWithCalibration(program, cal, TONE, 3);
  const truthShift = calibrate(program, TONE, 3, { programShift: shift });
  assert.equal(estimated.alignment.status, 'aligned');
  assert.ok(Math.abs(estimated.appliedShift - shift) < 0.1);
  // 标定时差恢复到亚帧，估计偏移与真值偏移走同一时基，结果应几乎完全相同。
  let maxDiff = 0;
  const n = Math.min(estimated.samples.length, truthShift.samples.length);
  for (let i = 0; i < n; i++) maxDiff = Math.max(maxDiff, Math.abs(estimated.samples[i] - truthShift.samples[i]));
  assert.ok(maxDiff < 1e-5, `估计时差与真值时差的输出最大差 ${maxDiff}`);
});

test('半帧对照下恒定变速的冲激标记落在校正后的时刻', () => {
  const shift = -0.5;
  const speed = 1.08;
  const nominalMarker = 2400;
  const cal = pulseCalibrationExample({ programShift: shift });
  const program = programReelExample({
    seconds: 2, programShift: shift, speed: () => speed,
    markerNominalFrame: nominalMarker, markerKind: 'impulse', tones: false,
  });
  const result = calibrateWithCalibration(program, cal, TONE, 3);
  assert.equal(result.alignment.status, 'aligned');

  // 原始节目轨中冲激的位置约为 nominalMarker/speed + shift。
  const raw = locateImpulse(program.tracks[0], nominalMarker / speed + shift, 0.05);
  const expectedOutput = programToOutput(result.segments, raw.frame);
  const found = locateImpulse(result.samples, expectedOutput, 0.03);
  assert.ok(Math.abs(found.frame - expectedOutput) < 1.5,
    `校正后标记 ${found.frame} 与时间轴预测 ${expectedOutput.toFixed(2)} 偏差过大`);

  // 解析期望：s<0 的边段按标称，重基后标记输出 ≈ nominalMarker + speed*shift。
  const analytic = nominalMarker + speed * shift;
  assert.ok(Math.abs(found.frame - analytic) < 3,
    `标记应出现在校正时刻 ${analytic} 附近，实际 ${found.frame}`);
});

test('校准片与节目带经 16 位 WAV 往返后仍能对准', () => {
  const shift = -0.5;
  const cal = pulseCalibrationExample({ programShift: shift });
  const calBack = readWave(writeWave(cal.rate, cal.tracks));
  assert.equal(calBack.tracks.length, 2);
  const alignment = alignCalibration(calBack);
  assert.equal(alignment.status, 'aligned');
  assert.ok(Math.abs(alignment.programShift - shift) < 0.05);

  const program = programReelExample({ seconds: 1.5, programShift: shift });
  const programBack = readWave(writeWave(program.rate, program.tracks));
  const result = calibrateWithCalibration(programBack, calBack, TONE, 0);
  assert.ok(result.samples.every(Number.isFinite));
  assert.equal(result.alignment.status, 'aligned');
});

test('既有校速管线回归：合成带帧数与演示基线一致', () => {
  const result = calibrate(example(), exampleTone, 3);
  assert.equal(result.samples.length, 49763);
  const clean = calibrate(example(false), exampleTone, 0);
  const track = completeSpeeds(observePilot(example(false).tracks[1], 16000, exampleTone), 0);
  const anchors = timeMap(track, example(false).tracks[0].length);
  assertSamplesEqual(clean.samples, resample(example(false).tracks[0], anchors), 'clean 路径与直接 resample 一致');
});

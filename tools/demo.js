import assert from 'node:assert/strict';
import { example, exampleTone, directionExample } from '../domain/pilot-sample.js';
import { calibrate } from '../domain/calibration.js';
import { crossings } from '../domain/crossings.js';
import { observePilot } from '../domain/pilot-track.js';
import { inputPosition } from '../domain/invert-map.js';
import { outputAtInput, sourceFrameAt } from '../domain/time-map.js';
import { describeCalibration } from '../domain/calibration-report.js';
import { readWave } from '../domain/wave-read.js';
import { writeWave } from '../domain/wave-write.js';

const source = example();
const run = (gap = 3) => calibrate(source, exampleTone, gap);
const corrected = (tape, gap) => calibrate(tape, exampleTone, gap);

// 反录脉冲带：前慢后快，两端可听出区别，中段每圈缺同一个脉冲。
function directionResult(gap = 3) {
  const result = corrected(directionExample(true), gap);
  const report = describeCalibration(result);
  const measured = result.track.filter(row => row.mode === 'measured');
  assert.equal(result.reversed, true);
  assert.equal(report.direction, -1);
  assert(measured.length && report.measured > 0);
  assert(result.track.some(row => row.mode !== 'measured'), '中段缺脉冲的窗口不应全按实测');
  assert(report.range[0] < .98 && report.range[1] > 1.03, '两端实测速度应有明显快慢');
  return result;
}

const cases = {
  input() { const input = readWave(writeWave(source.rate, source.tracks)); assert.equal(input.tracks[0].length, 48000); assert.equal(input.tracks.length, 2); return input.rate; },
  cross() { const edges = crossings(source.tracks[1]); assert(edges.length > 1100); assert(edges.every((edge, i) => !i || edge > edges[i-1])); return edges.length; },
  observe() { const rows = observePilot(source.tracks[1], source.rate, exampleTone); assert(rows.some(row => row.speed === null)); assert(rows.some(row => row.speed > 1.08)); return rows.length; },
  bridge() { const result = directionResult(); const report = describeCalibration(result); assert(report.bridged > 0); assert.equal(report.nominal, 0); return report.bridged; },
  fallback() { const result = describeCalibration(corrected(directionExample(true), 0)); assert.equal(result.bridged, 0); assert(result.nominal > 0); return result.nominal; },
  clock() { const map = run().anchors; assert(map.every((anchor,i) => !i || anchor.output > map[i-1].output)); const last = map.at(-1); assert(Math.abs(inputPosition(map.at(-2), last, last.output) - last.input) < 1e-8); return last.output; },
  resample() { const result = run(); assert(result.samples.length > source.tracks[0].length); assert(result.samples.every(Number.isFinite)); return result.samples.length; },
  reject() {
    assert.throws(() => calibrate({ rate: 16000, tracks: [new Float32Array(4000), new Float32Array(4000)] }, 400, 3), /可靠/);
    assert.throws(() => calibrate(source, 0, 3));
    // 全卷等间隔脉冲：判不出方向。
    assert.throws(() => calibrate({ rate: 16000, tracks: [new Float32Array(48000), guideOfEvenPulses()] }, 400, 3), /无法确认走带方向/);
    // 前后两端各有可靠完整周期但方向相反。
    assert.throws(() => calibrate(conflictingTape(), 400, 3), /无法确认走带方向/);
    return '保护通过';
  },
  clean() { const report = describeCalibration(calibrate(example(false), exampleTone, 0)); assert.equal(report.nominal, 0); return report.range; },
  direction() {
    const forward = corrected(directionExample(false), 3);
    const reverse = directionResult();
    // 反录带翻正后的节目顺序与正常带一致，两端快慢相同。
    const f = describeCalibration(forward), r = describeCalibration(reverse);
    assert.deepEqual(f.range.map(value => +value.toFixed(6)), r.range.map(value => +value.toFixed(6)));
    assert(Math.abs(f.outputFrames - r.outputFrames) <= 4);
    // 导频接线整体反相不改变判向或带速。
    const flipped = directionExample(true);
    for (const track of flipped.tracks) for (let i = 0; i < track.length; i++) track[i] = -track[i];
    const inverted = describeCalibration(corrected(flipped, 3));
    assert.equal(inverted.direction, -1);
    assert.deepEqual(inverted.range.map(value => +value.toFixed(6)), r.range.map(value => +value.toFixed(6)));
    // 采样起点错开也要一样判向：去掉开头不足一圈的残段。
    const offsetTape = directionExample(true);
    for (const track of offsetTape.tracks) track.set(track.subarray(3));
    const offset = describeCalibration(corrected({ rate: offsetTape.rate, tracks: offsetTape.tracks.map(track => track.subarray(0, track.length - 3)) }, 3));
    assert.equal(offset.direction, -1);
    return { forward: f.direction, reverse: r.direction, outputFrames: r.outputFrames };
  },
  seek() {
    const result = directionResult();
    // 从窗口点跳听：窗中心在校速节目中的位置由时基给出，且能从输出帧回查到源样帧。
    const row = result.track[result.track.length - 3];
    const program = result.inputFrames - 1 - row.center;
    const frame = outputAtInput(result.anchors, program);
    const source = sourceFrameAt(result, frame);
    assert(Math.abs(source - row.center) < 1);
    // 校速后播放时间从零向前：节目起点永远是输出零点，节目终点是输出末尾。
    assert.equal(outputAtInput(result.anchors, 0), 0);
    assert.equal(outputAtInput(result.anchors, result.inputFrames - 1), result.anchors.at(-1).output);
    // 反录素材的节目起点在 WAV 末尾，回查得到末尾源样帧。
    assert(Math.abs(sourceFrameAt(result, 0) - (result.reversed ? result.inputFrames - 1 : 0)) < 1);
    return Math.round(frame);
  },
  export() { const result = run(); const wave = readWave(writeWave(result.rate, [result.samples])); assert.equal(wave.tracks.length, 1); assert.equal(wave.tracks[0].length, result.samples.length); return describeCalibration(result); },
};

// 等间隔短脉冲：可检到脉冲但没有三脉冲周期形态。
function guideOfEvenPulses() {
  const guide = new Float32Array(48000);
  for (let index = 80; index < guide.length - 4; index += 160) {
    for (let k = 0; k < 5; k++) guide[index + k] = .7 * Math.sin(Math.PI * (k + .5) / 5);
  }
  return guide;
}

// 前半卷按正走排布，后半卷按反走排布。
function conflictingTape() {
  const rate = 16000, frames = 48000, period = rate / exampleTone;
  const voice = new Float32Array(frames), guide = new Float32Array(frames);
  const forward = [0, period / 6, period / 2], reverse = [0, period / 2, 5 * period / 6];
  for (let cycle = 0; cycle * period < frames - 4; cycle++) {
    const offsets = cycle * period < frames / 2 ? forward : reverse;
    for (const offset of offsets) {
      const index = Math.round(cycle * period + offset);
      for (let k = 0; k < 5; k++) if (index + k < frames) guide[index + k] += .7 * Math.sin(Math.PI * (k + .5) / 5);
    }
  }
  return { rate, tracks: [voice, guide] };
}

const id = process.argv[2];
if (id && !(id in cases)) throw new Error('未知演示场景。');
console.log(JSON.stringify(Object.fromEntries((id ? [id] : Object.keys(cases)).map(key => [key,cases[key]()]))));

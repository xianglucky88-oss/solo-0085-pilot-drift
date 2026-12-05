import assert from 'node:assert/strict';
import { example, exampleTone } from '../domain/pilot-sample.js';
import { calibrate } from '../domain/calibration.js';
import { crossings } from '../domain/crossings.js';
import { observePilot } from '../domain/pilot-track.js';
import { inputPosition } from '../domain/invert-map.js';
import { describeCalibration } from '../domain/calibration-report.js';
import { readWave } from '../domain/wave-read.js';
import { writeWave } from '../domain/wave-write.js';
import { timeMap } from '../domain/time-map.js';

// 未加锚点时输出时轴上的原节目秒位置（按导频积分）。
function inputPositionBase(map, seconds) {
  const input = Math.round(seconds * 16000);
  let index = 0;
  while (index < map.length - 2 && input > map[index + 1].input) index++;
  const left = map[index], right = map[index + 1];
  return (left.output + (right.output - left.output) * (input - left.input) / (right.input - left.input)) / 16000;
}

const source = example();
const run = (gap = 3) => calibrate(source, exampleTone, gap);
const cases = {
  input() { const input = readWave(writeWave(source.rate, source.tracks)); assert.equal(input.tracks[0].length, 48000); assert.equal(input.tracks.length, 2); return input.rate; },
  cross() { const edges = crossings(source.tracks[1]); assert(edges.length > 1100); assert(edges.every((edge, i) => !i || edge > edges[i-1])); return edges.length; },
  observe() { const rows = observePilot(source.tracks[1], source.rate, exampleTone); assert(rows.some(row => row.speed === null)); assert(rows.some(row => row.speed > 1.08)); return rows.length; },
  bridge() { const result = describeCalibration(run()); assert(result.bridged > 0); assert.equal(result.nominal, 0); return result.bridged; },
  fallback() { const result = describeCalibration(run(0)); assert.equal(result.bridged, 0); assert(result.nominal > 0); return result.nominal; },
  clock() { const map = run().anchors; assert(map.every((anchor,i) => !i || anchor.output > map[i-1].output)); const last = map.at(-1); assert(Math.abs(inputPosition(map.at(-2), last, last.output) - last.input) < 1e-8); return last.output; },
  anchors() {
    const base = run();
    const point = s => inputPositionBase(base.map, s);
    const list = [[0.5, point(0.5) + 0.008], [1.7, point(1.7) + 0.012], [2.6, point(2.6) + 0.02]];
    const aligned = calibrate(source, exampleTone, 3, list);
    assert(aligned.marks.every(mark => Math.abs(mark.errorFrames) < 1e-6));
    const changed = aligned.track.map((row, i) => [row, base.track[i]]);
    assert(aligned.track.every(row => row.ratio > 0 && row.ratio >= .8 && row.ratio <= 1.2));
    assert(changed.filter(([row, before]) => row.mode === 'measured' && Math.abs(row.ratio - before.ratio) > .045 + 1e-9).length === 0);
    const conflict = list => {
      try { calibrate(source, exampleTone, 3, list); } catch (error) {
        assert(error.conflict && error.conflict.first && error.conflict.second);
        assert.equal(error.result.samples.length, base.samples.length);
        return;
      }
      assert.fail('应由锚点冲突拒绝。');
    };
    conflict([[1, .4], [1, .8]]);
    conflict([[2, .9], [2.2, .8]]);
    conflict([[.5, .9]]);
    return aligned.marks.map(mark => [mark.targetSeconds, mark.outputSeconds]);
  },
  resample() { const result = run(); assert(result.samples.length > source.tracks[0].length); assert(result.samples.every(Number.isFinite)); return result.samples.length; },
  reject() { assert.throws(() => calibrate({ rate: 16000, tracks: [new Float32Array(4000), new Float32Array(4000)] }, 400, 3), /可靠/); assert.throws(() => calibrate(source, 0, 3)); return '保护通过'; },
  clean() { const report = describeCalibration(calibrate(example(false), exampleTone, 0)); assert.equal(report.nominal, 0); return report.range; },
  export() { const result = run(); const wave = readWave(writeWave(result.rate, [result.samples])); assert.equal(wave.tracks.length, 1); assert.equal(wave.tracks[0].length, result.samples.length); return describeCalibration(result); },
};
const id = process.argv[2];
if (id && !(id in cases)) throw new Error('未知演示场景。');
console.log(JSON.stringify(Object.fromEntries((id ? [id] : Object.keys(cases)).map(key => [key,cases[key]()]))));

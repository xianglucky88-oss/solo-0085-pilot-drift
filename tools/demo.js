import assert from 'node:assert/strict';
import { example, exampleTone } from '../domain/pilot-sample.js';
import { calibrate } from '../domain/calibration.js';
import { crossings } from '../domain/crossings.js';
import { observePilot } from '../domain/pilot-track.js';
import { inputPosition } from '../domain/invert-map.js';
import { describeCalibration } from '../domain/calibration-report.js';
import { readWave } from '../domain/wave-read.js';
import { writeWave } from '../domain/wave-write.js';
import { analyzeGaps, analyzeCueInterval } from '../domain/gap-analysis.js';
import { minTransferTime, maxTransferTime } from '../domain/reachability.js';

const source = example();
const run = (gap = 3) => calibrate(source, exampleTone, gap);
const cases = {
  input() { const input = readWave(writeWave(source.rate, source.tracks)); assert.equal(input.tracks[0].length, 48000); assert.equal(input.tracks.length, 2); return input.rate; },
  cross() { const edges = crossings(source.tracks[1]); assert(edges.length > 1100); assert(edges.every((edge, i) => !i || edge > edges[i-1])); return edges.length; },
  observe() { const rows = observePilot(source.tracks[1], source.rate, exampleTone); assert(rows.some(row => row.speed === null)); assert(rows.some(row => row.speed > 1.08)); return rows.length; },
  bridge() { const result = describeCalibration(run()); assert(result.bridged > 0); assert.equal(result.nominal, 0); return result.bridged; },
  fallback() { const result = describeCalibration(run(0)); assert.equal(result.bridged, 0); assert(result.nominal > 0); return result.nominal; },
  clock() { const map = run().anchors; assert(map.every((anchor,i) => !i || anchor.output > map[i-1].output)); const last = map.at(-1); assert(Math.abs(inputPosition(map.at(-2), last, last.output) - last.input) < 1e-8); return last.output; },
  resample() { const result = run(); assert(result.samples.length > source.tracks[0].length); assert(result.samples.every(Number.isFinite)); return result.samples.length; },
  reject() { assert.throws(() => calibrate({ rate: 16000, tracks: [new Float32Array(4000), new Float32Array(4000)] }, 400, 3), /可靠/); assert.throws(() => calibrate(source, 0, 3)); return '保护通过'; },
  clean() { const report = describeCalibration(calibrate(example(false), exampleTone, 0)); assert.equal(report.nominal, 0); return report.range; },
  export() { const result = run(); const wave = readWave(writeWave(result.rate, [result.samples])); assert.equal(wave.tracks.length, 1); assert.equal(wave.tracks[0].length, result.samples.length); return describeCalibration(result); },
  reach() {
    // 用设备速度界限与失锁两侧可信导频，求失锁区内口令的最早/最晚可达时间。
    const observed = observePilot(source.tracks[1], source.rate, exampleTone);
    const limits = { vmin: 0.9, vmax: 1.1, slewPerSecond: 2 };
    const gapIndex = observed.findIndex(row => row.speed === null);
    const leftRow = observed[gapIndex - 1];
    const rightRow = observed.slice(gapIndex).find(row => row.speed !== null);
    const sL = leftRow.center / source.rate, sR = rightRow.center / source.rate;
    const tMin = minTransferTime(leftRow.speed, rightRow.speed, sR - sL, limits);
    const tMax = maxTransferTime(leftRow.speed, rightRow.speed, sR - sL, limits);
    // 导频相位给出的自洽绝对时间：取可行历时区间中点。
    const times = observed.map(() => null);
    times[gapIndex - 1] = sL;
    times[observed.indexOf(rightRow)] = sL + (tMin + tMax) / 2;
    const midS = sL + (sR - sL) * 0.35; // 偏离中点，避免对称约束把窗口压成零宽
    const analysis = analyzeGaps(observed, source.rate, limits, { times, cues: [midS] });
    const cue = analysis.cues[0];
    assert.equal(cue.guaranteed, true);
    assert.ok(cue.earliestMs <= cue.latestMs);
    assert.ok(cue.latestMs - cue.earliestMs >= 0); // 毫秒级可达窗口
    const interval = analyzeCueInterval(analysis, midS - 0.02, midS + 0.02);
    assert.equal(interval.guaranteed, true);
    assert.ok(interval.minMs <= interval.maxMs);
    return { earliestMs: cue.earliestMs, latestMs: cue.latestMs, intervalMinMs: interval.minMs, intervalMaxMs: interval.maxMs };
  },
  conflict() {
    // 界限与两侧证据冲突：仍可标称导出，但时间标记为不可担保。
    const observed = observePilot(source.tracks[1], source.rate, exampleTone);
    const tight = { vmin: 0.5, vmax: 0.6, slewPerSecond: 2 }; // 实测速度约 0.97–1.10，必然越界
    const analysis = analyzeGaps(observed, source.rate, tight, { cues: [1.3] });
    assert.equal(analysis.gaps[0].status, 'conflict');
    assert.equal(analysis.cues[0].guaranteed, false);
    assert.ok('nominal' in analysis.cues[0]);
    return { status: analysis.gaps[0].status, nominalMs: analysis.cues[0].nominal };
  },
};
const id = process.argv[2];
if (id && !(id in cases)) throw new Error('未知演示场景。');
console.log(JSON.stringify(Object.fromEntries((id ? [id] : Object.keys(cases)).map(key => [key,cases[key]()]))));

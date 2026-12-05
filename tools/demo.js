import assert from 'node:assert/strict';
import { example, exampleTone } from '../domain/pilot-sample.js';
import { reel, reelHz, correctedSeconds } from '../domain/reel-sample.js';
import { calibrate } from '../domain/calibration.js';
import { crossings } from '../domain/crossings.js';
import { observePilot } from '../domain/pilot-track.js';
import { inputPosition } from '../domain/invert-map.js';
import { describeCalibration } from '../domain/calibration-report.js';
import { readWave } from '../domain/wave-read.js';
import { writeWave } from '../domain/wave-write.js';

const source = example();
const run = (gap = 3) => calibrate(source, exampleTone, gap);
const disturbed = reel();
const disturbedRun = calibrate(disturbed, reelHz, 3);
const outputAt = (input) => {
  const anchors = disturbedRun.anchors;
  let i = 0;
  while (i < anchors.length - 2 && anchors[i + 1].input < input) i++;
  const a = anchors[i], b = anchors[i + 1];
  const ratio = a.ratio + (b.ratio - a.ratio) * (input - a.input) / (b.input - a.input);
  return a.output + (input - a.input) * (a.ratio + ratio) / 2;
};
const landmarkSeconds = ({ start, end }) => (outputAt(end * disturbed.rate) - outputAt(start * disturbed.rate)) / disturbed.rate;
const cases = {
  input() { const input = readWave(writeWave(source.rate, source.tracks)); assert.equal(input.tracks[0].length, 48000); assert.equal(input.tracks.length, 2); return input.rate; },
  cross() { const edges = crossings(source.tracks[1]); assert(edges.length > 1100); assert(edges.every((edge, i) => !i || edge > edges[i-1])); return edges.length; },
  observe() { const rows = observePilot(source.tracks[1], source.rate, exampleTone).rows; assert(rows.some(row => row.speed === null)); assert(rows.some(row => row.speed > 1.08)); return rows.length; },
  bridge() { const result = describeCalibration(run()); assert(result.bridged > 0); assert.equal(result.nominal, 0); return result.bridged; },
  fallback() { const result = describeCalibration(run(0)); assert.equal(result.bridged, 0); assert(result.nominal > 0); return result.nominal; },
  clock() { const map = run().anchors; assert(map.every((anchor,i) => !i || anchor.output > map[i-1].output)); const last = map.at(-1); assert(Math.abs(inputPosition(map.at(-2), last, last.output) - last.input) < 1e-8); return last.output; },
  resample() { const result = run(); assert(result.samples.length > source.tracks[0].length); assert(result.samples.every(Number.isFinite)); return result.samples.length; },
  reject() { assert.throws(() => calibrate({ rate: 16000, tracks: [new Float32Array(4000), new Float32Array(4000)] }, 400, 3), /可靠/); assert.throws(() => calibrate(source, 0, 3)); return '保护通过'; },
  clean() { const report = describeCalibration(calibrate(example(false), exampleTone, 0)); assert.equal(report.nominal, 0); return report.range; },
  export() { const result = run(); const wave = readWave(writeWave(result.rate, [result.samples])); assert.equal(wave.tracks.length, 1); assert.equal(wave.tracks[0].length, result.samples.length); return describeCalibration(result); },
  disturbed() {
    const report = describeCalibration(disturbedRun);
    const burst = disturbedRun.track.filter(row => row.start >= .8 * disturbed.rate && row.start < .9 * disturbed.rate);
    const change = disturbedRun.track.filter(row => row.start >= 1.9 * disturbed.rate && row.start < 2.1 * disturbed.rate);
    const total = disturbedRun.anchors.at(-1).output / disturbed.rate;
    const truth = correctedSeconds(0, 3);
    const marks = disturbed.landmarks.map(landmarkSeconds);
    const naive = [];
    const rawEdges = crossings(disturbed.tracks[1]);
    for (let i = 1; i < rawEdges.length; i++) {
      const duration = rawEdges[i] - rawEdges[i - 1];
      if (duration >= disturbed.rate / reelHz / 1.2 && duration <= disturbed.rate / reelHz / .8) naive.push({ at: rawEdges[i], speed: disturbed.rate / reelHz / duration });
    }
    assert(disturbedRun.spikes >= 3, '窄尖峰应被抑制');
    assert(naive.some(p => p.at > .8 * disturbed.rate && p.at < .9 * disturbed.rate && p.speed > 1.05), '原始计数会把尖峰当成加速');
    assert(report.rejectedEdges >= 1, '相位不符的边沿应被剔除');
    assert(burst.every(row => Math.abs(row.ratio - 1) < .01), '尖峰不应被当成加速');
    assert(report.uncertain.length >= 1, '周数不确定的区段应被标出');
    assert(report.uncertain.every(range => range.start >= .88 * disturbed.rate && range.end <= 1.12 * disturbed.rate), '不确定区间应位于失锁段');
    assert(change.some(row => row.mode === 'measured' && row.ratio > 1.1), '真实的多周期变速应保留');
    assert(Math.abs(total - truth) < truth * .005, '总时长应接近无干扰记录');
    assert(marks.every((value, i) => Math.abs(value - disturbed.landmarks[i].seconds) < .005), '两处定位点时长应一致');
    // Audition check: the exported single-track WAV must carry the cue marks at
    // the same two landmark boundaries, so a listener hears the corrected spans.
    const exported = readWave(writeWave(disturbedRun.rate, [disturbedRun.samples]));
    const cues = exported.tracks[0];
    const peaks = [];
    let on = false;
    for (let i = 1; i < cues.length; i++) {
      const loud = Math.abs(cues[i]) > .36 && Math.abs(cues[i]) > Math.abs(cues[i - 1]) + .02;
      if (loud && !on) peaks.push(i);
      on = Math.abs(cues[i]) > .3;
    }
    const near = (point) => peaks.reduce((best, at) => (Math.abs(at - point) < Math.abs(best - point) ? at : best), Infinity);
    const heard = disturbed.landmarks.map(mark => (near(outputAt(mark.end * disturbed.rate)) - near(outputAt(mark.start * disturbed.rate))) / disturbed.rate);
    assert(heard.every((value, i) => Math.abs(value - disturbed.landmarks[i].seconds) < .006), '导出试听中定位点时长应一致');
    return { spikes: disturbedRun.spikes, uncertain: report.uncertain.length, measuredPeak: Math.max(...change.filter(row => row.mode === 'measured').map(row => row.ratio)), seconds: +total.toFixed(3), truth: +truth.toFixed(3), landmarks: marks.map(value => +value.toFixed(3)), heard: heard.map(value => +value.toFixed(3)) };
  },
};
const id = process.argv[2];
if (id && !(id in cases)) throw new Error('未知演示场景。');
console.log(JSON.stringify(Object.fromEntries((id ? [id] : Object.keys(cases)).map(key => [key,cases[key]()]))));

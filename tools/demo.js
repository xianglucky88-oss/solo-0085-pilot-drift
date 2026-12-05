import assert from 'node:assert/strict';
import { example, exampleTone } from '../domain/pilot-sample.js';
import { calibrate } from '../domain/calibration.js';
import { crossings } from '../domain/crossings.js';
import { observePilot } from '../domain/pilot-track.js';
import { inputPosition } from '../domain/invert-map.js';
import { outputPosition } from '../domain/time-map.js';
import { describeCalibration } from '../domain/calibration-report.js';
import { readWave } from '../domain/wave-read.js';
import { writeWave } from '../domain/wave-write.js';
import { frequencyAudit, rawPilotEvidence } from '../domain/frequency-audit.js';
import { stereoDelivery, monoDelivery } from '../domain/delivery.js';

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
  stereo() {
    const result = run();
    const wave = readWave(stereoDelivery(result));
    assert.equal(wave.tracks.length, 2);
    assert.equal(wave.tracks[0].length, result.samples.length);
    assert.equal(wave.tracks[1].length, result.pilotSamples.length);
    assert.equal(result.samples.length, result.pilotSamples.length);
    assert.equal(wave.rate, result.rate);
    return { channels: wave.tracks.length, frames: wave.tracks[0].length };
  },
  audit() {
    const result = run();
    const audit = frequencyAudit(result, source.tracks[1], .02);
    assert.equal(audit.summary.windows, audit.rows.length);
    assert(audit.summary.pass > 0);
    assert.equal(audit.summary.fail, 0);
    assert.equal(audit.summary.indeterminate, 2);
    const dropped = audit.rows.filter(row => row.status === 'indeterminate');
    assert(dropped.every(row => row.rawDropout && row.evidence.count === 0));
    assert(dropped.every(row => row.evidence.inputStart >= source.tracks[1].length * .25));
    return audit.summary;
  },
  tolerance() {
    const result = run();
    const audit = frequencyAudit(result, source.tracks[1], .001);
    assert(audit.summary.fail > 0);
    const failed = audit.rows.find(row => row.status === 'fail');
    assert(Math.abs(failed.deviation) > .001);
    assert(failed.evidence.count > 0);
    return { fail: audit.summary.fail, worst: failed.measuredFrequency };
  },
  traceback() {
    const result = run();
    const audit = frequencyAudit(result, source.tracks[1], .02);
    const rawEdges = crossings(source.tracks[1]);
    const gap = audit.rows.find(row => row.rawDropout);
    const evidence = rawPilotEvidence(rawEdges, result.anchors, gap.start, gap.end);
    assert.equal(evidence.count, 0);
    assert(evidence.inputStart < 23040 && evidence.inputEnd > 19200);
    const good = audit.rows.find(row => row.status === 'pass');
    const goodEvidence = rawPilotEvidence(rawEdges, result.anchors, good.start, good.end);
    assert(goodEvidence.count >= good.target);
    // 前向/逆向时基在区间端点互逆，回查位置与重采样使用同一映射。
    assert(Math.abs(outputPosition(result.anchors, goodEvidence.inputStart) - good.start) < 1);
    return { gapInputs: [evidence.inputStart, evidence.inputEnd], goodEdges: goodEvidence.count };
  },
  sameTake() {
    const result = run();
    const mono = readWave(monoDelivery(result));
    const stereo = readWave(stereoDelivery(result));
    assert.equal(stereo.tracks[0].length, mono.tracks[0].length);
    for (let i = 0; i < mono.tracks[0].length; i++) assert.equal(stereo.tracks[0][i], mono.tracks[0][i]);
    return '单双轨节目样本逐帧一致';
  },
};
const id = process.argv[2];
if (id && !(id in cases)) throw new Error('未知演示场景。');
console.log(JSON.stringify(Object.fromEntries((id ? [id] : Object.keys(cases)).map(key => [key,cases[key]()]))));

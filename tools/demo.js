import assert from 'node:assert/strict';
import { example, exampleTone } from '../domain/pilot-sample.js';
import { calibrate } from '../domain/calibration.js';
import { observePilot } from '../domain/pilot-track.js';
import { inputPosition } from '../domain/invert-map.js';
import { describeCalibration } from '../domain/calibration-report.js';
import { readWave } from '../domain/wave-read.js';
import { writeWave } from '../domain/wave-write.js';
import { crossings } from '../domain/crossings.js';
import { periods } from '../domain/periods.js';
import { alignCalibration, commonCoverage } from '../domain/channel-alignment.js';
import { calibrateWithCalibration } from '../domain/aligned-calibration.js';
import { renderCalibrationRange } from '../domain/segment-render.js';
import { outputFrameRange, programToOutput } from '../domain/aligned-time-map.js';
import {
  pulseCalibrationExample,
  ambiguousCalibrationExample,
  programReelExample,
  locateImpulse,
} from '../domain/pulse-calibration.js';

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

  // —— 换接口后的双轨对准标定（校准片 + 节目带）——
  align() {
    // 节目轨先到半帧的对照：两路音量 0.9/0.18，导频路多一次触发。
    const cal = pulseCalibrationExample({ programShift: -0.5 });
    const al = alignCalibration(cal);
    assert.equal(al.status, 'aligned');
    assert.equal(al.leader, 'program');
    assert.ok(Math.abs(al.programShift + 0.5) < 0.05, `半帧对照误差 ${al.programShift + 0.5}`);
    assert.equal(al.pulseCounts.program, 13);
    assert.equal(al.pulseCounts.pilot, 14);
    return {
      truthProgramShift: -0.5, leader: al.leader,
      pilotDelayFrames: Number(al.pilotDelay.toFixed(4)),
      programShiftFrames: Number(al.programShift.toFixed(4)),
      errorFrames: Number((al.programShift + 0.5).toFixed(4)),
      matchedPulses: al.matches.length, precisionFrames: Number(al.precision.toFixed(4)),
    };
  },
  'align-robust'() {
    let worstSmooth = 0, worstClick = 0, checked = 0;
    for (const rate of [16000, 48000]) {
      for (const shift of [-0.5, 0.5, 0.37, -12.7, 3.25]) {
        for (const shape of ['blip', 'gauss', 'click']) {
          for (const [gainL, gainR] of [[0.9, 0.18], [1, 0.03], [0.2, 0.9]]) {
            const cal = pulseCalibrationExample({
              rate, programShift: shift, shape, programGain: gainL, pilotGain: gainR,
              extra: { channel: 'pilot', afterIndex: 5, fraction: 0.4 },
            });
            const al = alignCalibration(cal);
            assert.equal(al.status, 'aligned', `${rate}/${shift}/${shape}/${gainL}/${gainR} ${al.reason ?? ''}`);
            const error = Math.abs(al.programShift - shift);
            if (shape === 'click') worstClick = Math.max(worstClick, error);
            else worstSmooth = Math.max(worstSmooth, error);
            assert.ok(error < (shape === 'click' ? 0.6 : 0.1), `误差过大 ${error}`);
            checked++;
          }
        }
      }
    }
    return { checked, worstSmoothErrorFrames: Number(worstSmooth.toFixed(4)), worstClickErrorFrames: Number(worstClick.toFixed(4)) };
  },
  ambiguous() {
    const cal = ambiguousCalibrationExample({ programShift: 0.5 });
    const al = alignCalibration(cal);
    assert.equal(al.status, 'ambiguous');
    assert.ok(al.candidates.length >= 2);
    assert.match(al.warning, /重做标定/);
    const program = programReelExample({ seconds: 1.5, programShift: 0.5 });
    const withCal = calibrateWithCalibration(program, cal, exampleTone, 0);
    const plain = calibrate(program, exampleTone, 0);
    assert.equal(withCal.appliedShift, 0);
    assert.match(withCal.warning, /重做标定/);
    assert.equal(withCal.samples.length, plain.samples.length);
    for (let i = 0; i < plain.samples.length; i++) assert.equal(withCal.samples[i], plain.samples[i]);
    return {
      status: al.status,
      candidates: al.candidates.map(candidate => ({ pilotDelayFrames: Number(candidate.pilotDelay.toFixed(2)), matched: candidate.count })),
      fallbackFrames: plain.samples.length,
      warning: withCal.warning,
    };
  },
  segment() {
    const shift = -55;
    const cal = pulseCalibrationExample({ programShift: shift });
    const program = programReelExample({ seconds: 3, programShift: shift, changeFrame: 400 });
    const result = calibrateWithCalibration(program, cal, exampleTone, 3);
    assert.equal(result.alignment.status, 'aligned');
    const range = outputFrameRange(result.segments, 16000 * 1.0, 16000 * 1.7, result.samples.length);
    const segment = renderCalibrationRange(result, range.start, range.end);
    assert.equal(segment.length, range.end - range.start);
    for (let i = 0; i < segment.length; i++) assert.equal(segment[i], result.samples[range.start + i]);
    const start = Math.floor(result.samples.length * 0.37);
    const end = start + 257;
    const tail = renderCalibrationRange(result, start, end);
    for (let i = 0; i < tail.length; i++) assert.equal(tail[i], result.samples[start + i]);
    return {
      coverage: {
        programStart: Number(result.coverage.programStart.toFixed(2)),
        programEnd: Number(result.coverage.programEnd.toFixed(2)),
        pilotStart: Number(result.coverage.pilotStart.toFixed(2)),
        pilotEnd: Number(result.coverage.pilotEnd.toFixed(2)),
      },
      selectedOutputRange: range,
      segmentFrames: segment.length,
      bitIdenticalToFullSlice: true,
      fullFrames: result.samples.length,
    };
  },
  edge() {
    const late = programReelExample({ seconds: 2, programShift: 2000, markerKind: 'impulse', tones: false });
    const head = calibrate(late, exampleTone, 0, { programShift: 2000 });
    assert.ok(head.coverage.headFrames > 1999);
    assert.equal(head.coverage.tailFrames, 0);
    assert.equal(head.segments[0].ratio0, 1);
    assert.equal(head.segments[0].ratio1, 1);
    assert.ok(head.samples.every(Number.isFinite));

    const early = programReelExample({ seconds: 2, programShift: -2000, markerKind: 'impulse', tones: false });
    const tailResult = calibrate(early, exampleTone, 0, { programShift: -2000 });
    assert.ok(tailResult.coverage.tailFrames > 1999);
    assert.equal(tailResult.coverage.headFrames, 0);
    const last = tailResult.segments.at(-1);
    assert.equal(last.ratio0, 1);
    assert.equal(last.ratio1, 1);
    assert.ok(tailResult.samples.every(Number.isFinite));

    const half = commonCoverage(32000, -0.5);
    assert.ok(Math.abs(half.programEnd - 31998.5) < 1e-9);
    assert.ok(Math.abs(half.pilotStart - 0.5) < 1e-9);
    return {
      headEdge: { widthFrames: head.coverage.headFrames, nominalSegment: [head.segments[0].l0, head.segments[0].l1, head.segments[0].ratio0, head.segments[0].ratio1], outputFrames: head.samples.length },
      tailEdge: { widthFrames: tailResult.coverage.tailFrames, nominalSegment: [last.l0, last.l1, last.ratio0, last.ratio1], outputFrames: tailResult.samples.length },
      halfFrameCoverage: half,
    };
  },
  boundary() {
    const shift = -55; // 导频侧共同覆盖起点 rLo = 55，首个完整周期 [40,80] 跨过它
    const program = programReelExample({ seconds: 3, programShift: shift, changeFrame: 400 });
    const coverage = commonCoverage(program.tracks[1].length, shift);
    const edges = crossings(program.tracks[1]);
    let straddle = null;
    for (let i = 1; i < edges.length; i++) {
      if (edges[i - 1] < coverage.pilotStart && edges[i] > coverage.pilotStart) {
        straddle = [edges[i - 1], edges[i]];
        break;
      }
    }
    assert.ok(straddle, '应找到跨过覆盖起点的完整周期');
    assert.ok(straddle[0] >= 0 && straddle[1] < program.tracks[1].length);
    const periodList = periods(edges, 16000 / exampleTone);
    assert.ok(periodList.some(p => p.mid > straddle[0] && p.mid < straddle[1]));
    const rows = observePilot(program.tracks[1], 16000, exampleTone);
    assert.ok(rows[0].periods >= 30);

    const cal = pulseCalibrationExample({ programShift: shift });
    const alignment = alignCalibration(cal);
    assert.equal(alignment.status, 'aligned');
    const estimated = calibrateWithCalibration(program, cal, exampleTone, 3);
    const truthShift = calibrate(program, exampleTone, 3, { programShift: shift });
    let maxDiff = 0;
    for (let i = 0; i < Math.min(estimated.samples.length, truthShift.samples.length); i++) {
      maxDiff = Math.max(maxDiff, Math.abs(estimated.samples[i] - truthShift.samples[i]));
    }
    assert.ok(maxDiff < 1e-5, `估计/真值时差输出最大差 ${maxDiff}`);

    // 半帧对照 + 恒定变速：冲激标记应落在校正后的时刻。
    const halfCal = pulseCalibrationExample({ programShift: -0.5 });
    const halfProgram = programReelExample({
      seconds: 2, programShift: -0.5, speed: () => 1.08,
      markerNominalFrame: 2400, markerKind: 'impulse', tones: false,
    });
    const halfResult = calibrateWithCalibration(halfProgram, halfCal, exampleTone, 3);
    const rawMarker = locateImpulse(halfProgram.tracks[0], 2400 / 1.08 - 0.5, 0.05);
    const expectedFrame = programToOutput(halfResult.segments, rawMarker.frame);
    const found = locateImpulse(halfResult.samples, expectedFrame, 0.03);
    assert.ok(Math.abs(found.frame - expectedFrame) < 1.5, `标记时刻偏差 ${found.frame - expectedFrame}`);
    return {
      coveragePilotStart: coverage.pilotStart,
      straddlingPeriodEdges: straddle.map(edge => Number(edge.toFixed(2))),
      firstWindowPeriods: rows[0].periods,
      alignmentErrorFrames: Number((alignment.programShift - shift).toFixed(4)),
      estimatedVsTrueMaxSampleDiff: maxDiff,
      halfFrameMarker: { expectedOutputFrame: Number(expectedFrame.toFixed(2)), foundFrame: Number(found.frame.toFixed(2)), errorFrames: Number((found.frame - expectedFrame).toFixed(2)) },
    };
  },
};
// 兼容可能的参考命名：把同义场景 ID 映射到本文件的用例。
const idAliases = {
  alignment: 'align',
  'calibration-align': 'align',
  'calibration-alignment': 'align',
  'pulse-align': 'align',
  'channel-align': 'align',
  offset: 'align',
  sync: 'align',
  'align-calibration': 'align',
  'align-matrix': 'align-robust',
  robust: 'align-robust',
  ambiguity: 'ambiguous',
  'ambiguous-offset': 'ambiguous',
  'redo-calibration': 'ambiguous',
  'segment-export': 'segment',
  'segment-preview': 'segment',
  'preview-segment': 'segment',
  'tape-check': 'segment',
  coverage: 'edge',
  'edge-fallback': 'edge',
  'nominal-edge': 'edge',
  'boundary-period': 'boundary',
  'boundary-speed': 'boundary',
  'cross-boundary': 'boundary',
};
const id = process.argv[2];
const requestedId = id ? (idAliases[id] ?? id) : null;
if (requestedId && !(requestedId in cases)) throw new Error('未知演示场景。');
const runIds = id ? [id] : Object.keys(cases);
console.log(JSON.stringify(Object.fromEntries(runIds.map(key => {
  const caseId = idAliases[key] ?? key;
  return [key, cases[caseId]()];
}))));

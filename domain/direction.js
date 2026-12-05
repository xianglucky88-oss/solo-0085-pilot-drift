import { detectPulses } from './pulses.js';

const separatorTolerance = .15;
const continuousDuty = .38;
const evenGapTolerance = .18;

function spansBetween(positions) {
  const gaps = [];
  for (let index = 1; index < positions.length; index++) gaps.push(positions[index] - positions[index - 1]);
  return gaps;
}

// 周期内相邻脉冲（含跨周期）间隔依次为 1/6、1/3、1/2。
// 正常走带每圈在时间上先疏后密；反录时同一圈在时间上倒序，变成先密后疏。
// 只看间隔大小顺序，与脉冲极性和采样起点无关。
function classify(positions, expected) {
  const gaps = spansBetween(positions);
  const found = [];
  for (let first = 0; first + 2 < gaps.length; first++) {
    const spans = [gaps[first], gaps[first + 1], gaps[first + 2]];
    const duration = spans[0] + spans[1] + spans[2];
    if (duration < expected / 1.2 || duration > expected / .8) continue;
    const targets = [duration / 6, duration / 3, duration / 2];
    const sorted = [...spans].sort((a, b) => a - b);
    if (!sorted.every((value, index) => Math.abs(value - targets[index]) <= targets[index] * separatorTolerance)) continue;
    const classes = spans.map(value => sorted.indexOf(value));
    const direction = classes[0] === 0 && classes[1] === 1 && classes[2] === 2 ? 1
      : classes[0] === 2 && classes[1] === 1 && classes[2] === 0 ? -1 : 0;
    if (!direction) continue;
    found.push({ first, direction, duration, startFrame: positions[first], endFrame: positions[first + 3], center: (positions[first] + positions[first + 3]) / 2 });
  }
  return found;
}

function evenlySpaced(positions) {
  if (positions.length < 4) return true;
  const gaps = spansBetween(positions);
  const mean = gaps.reduce((total, value) => total + value, 0) / gaps.length;
  return mean > 0 && gaps.every(value => Math.abs(value - mean) <= mean * evenGapTolerance);
}

function majority(values) {
  const forward = values.filter(value => value === 1).length;
  const reverse = values.filter(value => value === -1).length;
  return forward - reverse === 0 ? 0 : forward > reverse ? 1 : -1;
}

export function readPilotDirection(pilot, rate, frequency) {
  const expected = rate / frequency;
  const pulses = detectPulses(pilot);
  if (pulses.duty > continuousDuty) return { mode: 'continuous', direction: 0, pulses, expected };
  if (pulses.positions.length < 3) return { mode: 'none', direction: 0, pulses, expected, reason: 'none' };

  const found = classify(pulses.positions, expected);
  if (!found.length) {
    return { mode: 'ambiguous', direction: 0, pulses, expected, triads: found, reason: evenlySpaced(pulses.positions) ? 'even' : 'incomplete' };
  }

  const middle = pilot.length / 2;
  const head = majority(found.filter(row => row.center < middle).map(row => row.direction));
  const tail = majority(found.filter(row => row.center >= middle).map(row => row.direction));
  if (head && tail && head !== tail) {
    return { mode: 'ambiguous', direction: 0, pulses, expected, triads: found, reason: 'conflict' };
  }
  const direction = majority(found.map(row => row.direction));
  if (!direction) return { mode: 'ambiguous', direction: 0, pulses, expected, triads: found, reason: 'even' };
  return { mode: 'periodic', direction, pulses, expected, triads: found };
}

// 每个完整三脉冲周期换算成一个实测速度，按完整一圈的时长计。
// 观测点留在原 WAV 样帧坐标里：速度窗仍按 WAV 样帧排列，只有节目时基在反录时翻正。
export function periodicObservations(found, expected) {
  return found.map(row => ({
    mid: row.center,
    speed: expected / row.duration,
    start: row.startFrame,
    end: row.endFrame,
    periods: 3,
  })).sort((a, b) => a.mid - b.mid);
}

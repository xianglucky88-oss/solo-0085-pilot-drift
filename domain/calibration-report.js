import { gapRuns } from './gaps.js';

export function describeCalibration(result) {
  const measured = result.track.filter(row => row.mode === 'measured');
  const speeds = measured.map(row => row.speed);
  return { inputFrames: result.anchors.at(-1).input + 1, outputFrames: result.samples.length,
    rate: result.rate, frequency: result.frequency, gapWindows: result.gapWindows,
    direction: result.direction, reversed: result.reversed,
    measured: measured.length,
    bridged: result.track.filter(row => row.mode === 'bridged').length,
    nominal: result.track.filter(row => row.mode === 'nominal').length,
    range: speeds.length ? [Math.min(...speeds), Math.max(...speeds)] : [], gaps: gapRuns(result.track) };
}

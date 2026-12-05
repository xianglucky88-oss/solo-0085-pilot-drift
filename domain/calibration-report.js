import { gapRuns } from './gaps.js';

export function describeCalibration(result) {
  const measured = result.track.filter(row => row.mode === 'measured');
  return { inputFrames: result.anchors.at(-1).input + 1, outputFrames: result.samples.length,
    rate: result.rate, frequency: result.frequency, gapWindows: result.gapWindows,
    measured: measured.length,
    bridged: result.track.filter(row => row.mode === 'bridged').length,
    nominal: result.track.filter(row => row.mode === 'nominal').length,
    range: [Math.min(...measured.map(row => row.speed)), Math.max(...measured.map(row => row.speed))],
    spikes: result.spikes, rejectedEdges: result.rejected, uncertain: result.uncertain, gaps: gapRuns(result.track) };
}

import { gapRuns } from './gaps.js';

export function describeCalibration(result) {
  const measured = result.track.filter(row => row.mode === 'measured');
  return { inputFrames: result.frames ?? (result.map.at(-1).input + 1), outputFrames: result.samples.length,
    rate: result.rate, frequency: result.frequency, gapWindows: result.gapWindows,
    measured: measured.length,
    bridged: result.track.filter(row => row.mode === 'bridged').length,
    nominal: result.track.filter(row => row.mode === 'nominal').length,
    range: [Math.min(...measured.map(row => row.speed)), Math.max(...measured.map(row => row.speed))],
    // 锚点校正后的导出速度落在哪些输出窗口，以及每处锚点的目标偏差。
    aligned: result.marks?.length ? result.marks.map(anchor => ({
      label: anchor.label, input: anchor.input, inputSeconds: anchor.inputSeconds,
      targetSeconds: anchor.targetSeconds, outputSeconds: anchor.outputSeconds, errorFrames: anchor.errorFrames,
    })) : [],
    guideRange: result.guideTrack ? [
      Math.min(...result.guideTrack.map(row => row.ratio)), Math.max(...result.guideTrack.map(row => row.ratio)),
    ] : null,
    gaps: gapRuns(result.track) };
}

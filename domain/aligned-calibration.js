// 校准片 + 节目带的完整对准校速流程。
//
// 1. 用校准片（同一串非等间隔脉冲送入两路）求领先通道与亚帧时差；
// 2. 对准明确时，把时差交给 calibrate，只平移导频证据对应的节目位置；
// 3. 两个时差同样说得通（ambiguous）或脉冲证据不足（unresolved）时，
//    保留未加偏移的现有校速结果（programShift=0），并在 warning 中
//    要求录音师重做标定——绝不在歧义下静默选择一个时差。

import { alignCalibration } from './channel-alignment.js';
import { calibrate } from './calibration.js';

export function calibrateWithCalibration(programInput, calibrationInput, frequency, gapWindows, options = {}) {
  if (programInput?.rate !== calibrationInput?.rate) {
    throw new Error('校准片与节目带的采样率不一致；须用同一采样率和接口设置录制。');
  }
  const alignment = alignCalibration(calibrationInput, options.alignment ?? {});

  if (alignment.status === 'aligned') {
    const result = calibrate(programInput, frequency, gapWindows, { programShift: alignment.programShift });
    return {
      ...result,
      alignment,
      appliedShift: alignment.programShift,
      warning: null,
    };
  }

  // 歧义 / 证据不足：保留现有校速结果（不应用任何通道偏移）。
  const result = calibrate(programInput, frequency, gapWindows, null);
  const warning = alignment.status === 'ambiguous'
    ? alignment.warning
    : `校准片未能可靠对准（${alignment.reason ?? '脉冲证据不足'}），本次按无时差的现有校速结果导出，请重做标定。`;
  return {
    ...result,
    alignment,
    appliedShift: 0,
    warning,
  };
}

// 供 UI/演示复用：只解析校准片并生成给用户看的对准摘要。
export function alignmentSummary(alignment, rate = 16000) {
  const milliseconds = frames => (frames / rate) * 1000;
  const leaderText = {
    program: '节目轨（左）领先',
    pilot: '导频轨（右）领先',
    same: '两路基本同相',
  }[alignment.leader] ?? '未知';
  return {
    status: alignment.status,
    leader: alignment.leader,
    leaderText,
    pilotDelayFrames: alignment.pilotDelay,
    programShiftFrames: alignment.programShift,
    leadMilliseconds: milliseconds(alignment.leadFrames ?? 0),
    precisionFrames: alignment.precision,
    pulseCounts: alignment.pulseCounts,
    matchedPulses: alignment.matches?.length ?? 0,
    warning: alignment.warning ?? null,
    reason: alignment.reason ?? null,
  };
}

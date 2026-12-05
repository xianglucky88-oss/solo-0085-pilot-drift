import { observePilot } from './pilot-track.js';
import { completeSpeeds } from './speed-track.js';
import { timeMap } from './time-map.js';
import { resample } from './resample.js';
import { alignedTimeMap } from './aligned-time-map.js';
import { resampleAligned } from './segment-render.js';

// alignment 可为：
//   - 空：沿用左右帧索引对齐的原时基（旧行为，逐样不变）；
//   - 数字：校准片测得的 programShift（E_program - E_pilot，帧）；
//   - 对象：{ programShift } 或带 programShift/shift 的对准结果。
export function calibrationShift(alignment) {
  if (alignment == null) return 0;
  if (typeof alignment === 'number') return alignment;
  if (Number.isFinite(alignment.programShift)) return alignment.programShift;
  if (Number.isFinite(alignment.shift)) return alignment.shift;
  return 0;
}

export function calibrate(input, frequency, gapWindows, alignment = null) {
  const { rate, tracks } = input;
  if (tracks.length !== 2 || tracks[0].length !== tracks[1].length || tracks[0].length < rate / 5) {
    throw new Error('需要至少 0.2 秒的双声道 PCM。');
  }
  if (!Number.isInteger(gapWindows) || gapWindows < 0 || gapWindows > 10) throw new Error('桥接窗口数须为 0–10 的整数。');
  const observed = observePilot(tracks[1], rate, frequency);
  if (observed.every(row => row.speed === null)) throw new Error('没有可靠的导频窗口。');
  const track = completeSpeeds(observed, gapWindows);
  const programShift = calibrationShift(alignment);

  if (!Number.isFinite(programShift) || Math.abs(programShift) >= tracks[0].length) {
    throw new Error('校准时差无效或超出素材长度。');
  }

  const base = { rate, frequency, gapWindows, track, source: tracks[0] };

  // 无时差（或时差为 0）：走原有锚点时基与重采样，保持既有结果。
  if (programShift === 0) {
    const anchors = timeMap(track, tracks[0].length);
    return { ...base, programShift: 0, anchors, samples: resample(tracks[0], anchors) };
  }

  // 有接口固定时差：只把导频证据对应的节目位置平移 programShift，
  // 节目边段按标称速补齐，片段渲染与全长导出共用同一分段时基。
  const map = alignedTimeMap(track, tracks[0].length, programShift);
  const samples = resampleAligned(tracks[0], map.segments);
  return {
    ...base,
    programShift,
    anchors: map.segments.map(segment => ({
      input: segment.l1, ratio: segment.ratio1, output: segment.out1,
    })),
    segments: map.segments,
    coverage: map.coverage,
    samples,
  };
}

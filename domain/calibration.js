import { observePilot } from './pilot-track.js';
import { completeSpeeds, alignToAnchors, minimumRatio, maximumRatio, measuredTolerance } from './speed-track.js';
import { resolveAnchors, parseAnchors, anchorLabel, anchorPoints, endLabel } from './anchors.js';
import { timeMap, outputPosition } from './time-map.js';
import { resample } from './resample.js';

// 外部核对位置可用成对数组 [原节目秒, 目标秒] 或对象。对象里 frame / inputFrame / sample
// 表示原节目样帧，inputSeconds / seconds 表示秒，targetFrames 表示目标样帧；
// 裸 input 为非整数时按秒，target 明显超过节目时长时按样帧。
function anchorFields(entry) {
  if (Array.isArray(entry)) return { inputSeconds: Number(entry[0]), targetSeconds: Number(entry[1]) };
  return {
    input: entry.input,
    frame: entry.inputFrame ?? entry.frame ?? entry.sample,
    inputSeconds: entry.inputSeconds ?? entry.seconds,
    target: entry.target ?? entry.targetSeconds ?? entry.time,
    targetFrames: entry.targetFrames,
  };
}

export function anchorEntries(source, rate, frames) {
  return (source ?? []).map((entry, index) => {
    const fields = anchorFields(entry);
    let input;
    if (Number.isInteger(fields.frame) && fields.frame >= 0) input = fields.frame;
    else if (Number.isInteger(fields.input) && fields.input >= 0) input = fields.input;
    else {
      const seconds = Number(fields.inputSeconds ?? (Number.isFinite(fields.input) ? fields.input : 0));
      input = Math.round(seconds * rate);
    }
    let targetSeconds;
    if (fields.targetFrames !== undefined) targetSeconds = Number(fields.targetFrames) / rate;
    else if (fields.targetSeconds !== undefined) targetSeconds = Number(fields.targetSeconds);
    else {
      const target = Number(fields.target);
      // 超过节目时长两倍的数值不可能是一秒以上的目标时间，按样帧处理。
      targetSeconds = target > frames * 2 ? target / rate : target;
    }
    if (!Number.isFinite(targetSeconds) || input < 0 || targetSeconds < 0) {
      throw new Error(`第 ${index + 1} 处锚点须给出非负的原节目样帧与目标时间。`);
    }
    if (input > frames - 1) throw new Error(`第 ${index + 1} 处锚点超出节目长度。`);
    const target = targetSeconds * rate;
    return { input, target, targetSeconds, line: index, raw: entry, label: anchorLabel({ input, target }, rate) };
  });
}

export function resolveAnchorSource(source, rate, frames, tolerance = 1e-9) {
  if (typeof source === 'string') {
    if (!source.trim()) return { anchors: [], start: null, end: null };
    return parseAnchors(source, rate, frames, tolerance);
  }
  if (source && !Array.isArray(source) && (source.anchors || source.points)) return source;
  const entries = anchorEntries(source, rate, frames);
  return entries.length ? resolveAnchors(entries, rate, frames, tolerance) : { anchors: [], start: null, end: null };
}

function anchorEvidence(anchors, track, frames, rate) {
  return anchors.map(anchor => ({
    label: anchor.label,
    input: anchor.input,
    inputSeconds: anchor.input / rate,
    target: anchor.target,
    targetSeconds: anchor.target / rate,
    output: outputPosition(track, frames, anchor.input),
    outputSeconds: outputPosition(track, frames, anchor.input) / rate,
    errorFrames: outputPosition(track, frames, anchor.input) - anchor.target,
  }));
}

function anchorUnreachable(points, track) {
  const toLabel = point => point.label ?? `原节目 ${(point.input).toFixed(0)} 帧`;
  const error = new Error(`锚点冲突：${toLabel(points[0])} 与 ${toLabel(points.at(-1))} 之间需要的带速超出了允许区间；已保留原来的导频校速结果。`);
  error.conflict = { first: toLabel(points[0]), second: toLabel(points.at(-1)) };
  error.feasible = false;
  return error;
}

export function calibrate(input, frequency, gapWindows, sourceAnchors = [], options = {}) {
  if (sourceAnchors && !Array.isArray(sourceAnchors) && typeof sourceAnchors !== 'string'
    && sourceAnchors.points === undefined && sourceAnchors.anchors === undefined) {
    options = sourceAnchors;
    sourceAnchors = options.anchors ?? [];
  }
  const { rate, tracks } = input;
  if (tracks.length !== 2 || tracks[0].length !== tracks[1].length || tracks[0].length < rate / 5) {
    throw new Error('需要至少 0.2 秒的双声道 PCM。');
  }
  if (!Number.isInteger(gapWindows) || gapWindows < 0 || gapWindows > 10) throw new Error('桥接窗口数须为 0–10 的整数。');
  const observed = observePilot(tracks[1], rate, frequency);
  if (observed.every(row => row.speed === null)) throw new Error('没有可靠的导频窗口。');
  const frames = tracks[0].length;
  const baseTrack = completeSpeeds(observed, gapWindows);
  const baseMap = timeMap(baseTrack, frames);
  // anchors 保留为时基锚点（原始→输出映射），marks 是外部秒表核对处的结果。
  const result = (track, map, marks, guideTrack) => ({
    rate, frequency, gapWindows, frames, track, map, anchors: map, marks, guideTrack,
    samples: resample(tracks[0], map),
  });

  let resolved;
  try {
    resolved = resolveAnchorSource(sourceAnchors, rate, frames, options.anchorTolerance ?? 1e-9);
  } catch (error) {
    error.result = result(baseTrack, baseMap, [], baseTrack);
    throw error;
  }
  if (!resolved.anchors.length) return result(baseTrack, baseMap, [], baseTrack);
  const points = resolved.points ?? anchorPoints(resolved.anchors, rate, frames);

  let track;
  try {
    track = alignToAnchors(baseTrack, points, frames, options.alignTolerance ?? 1e-6);
    const outside = track.filter(row => row.ratio < minimumRatio || row.ratio > maximumRatio);
    if (outside.length) throw anchorUnreachable(points, track);
  } catch (error) {
    // 冲突时保留原来的导频校速结果，不导出看起来对齐却拉坏节目音调的版本。
    error.track = baseTrack;
    error.map = baseMap;
    error.guideTrack = baseTrack;
    error.result = result(baseTrack, baseMap, [], baseTrack);
    throw error;
  }
  const map = timeMap(track, frames);
  const marks = anchorEvidence(resolved.anchors, track, frames, rate);
  return result(track, map, marks, baseTrack);
}

export { minimumRatio, maximumRatio, measuredTolerance, endLabel };

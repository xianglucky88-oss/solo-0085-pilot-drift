// 按同一条全长校速时间轴渲染指定输出帧区间。
// 区间渲染与全长 resample 使用完全相同的逐帧逆映射和游标规则，因此
// renderCalibrationRange(result, a, b) 的样值必须与
// result.samples.subarray(a, b) 逐样相等——核带片段与日后全长版截帧一致。

import { inputPosition } from './invert-map.js';
import { linearSample } from './interpolate.js';
import { outputFrameRange } from './aligned-time-map.js';

function locateAnchorSegment(anchors, frame, initial = 0) {
  let segment = initial;
  while (segment < anchors.length - 2 && frame > anchors[segment + 1].output) segment++;
  return segment;
}

function locateMapSegment(segments, frame, initial = 0) {
  let segment = initial;
  while (segment < segments.length - 1 && frame > segments[segment].out1) segment++;
  return segment;
}

// 旧版锚点时基（timeMap 产物）的区间渲染。
export function renderAnchorRange(source, anchors, startFrame, endFrame) {
  const start = Math.max(0, Math.min(startFrame, endFrame));
  const end = Math.max(0, endFrame);
  const output = new Float32Array(end - start);
  if (end <= start || anchors.length < 2) return output;
  let segment = locateAnchorSegment(anchors, start);
  for (let frame = start; frame < end; frame++) {
    while (segment < anchors.length - 2 && frame > anchors[segment + 1].output) segment++;
    output[frame - start] = linearSample(
      source,
      inputPosition(anchors[segment], anchors[segment + 1], frame),
    );
  }
  return output;
}

// 对齐分段时基（alignedTimeMap 产物）的区间渲染。
export function renderSegmentRange(source, segments, startFrame, endFrame) {
  const start = Math.max(0, Math.min(startFrame, endFrame));
  const end = Math.max(0, endFrame);
  const output = new Float32Array(end - start);
  if (end <= start || segments.length === 0) return output;
  let segment = locateMapSegment(segments, start);
  for (let frame = start; frame < end; frame++) {
    while (segment < segments.length - 1 && frame > segments[segment].out1) segment++;
    const current = segments[segment];
    output[frame - start] = linearSample(
      source,
      inputPosition(
        { input: current.l0, ratio: current.ratio0, output: current.out0 },
        { input: current.l1, ratio: current.ratio1, output: current.out1 },
        frame,
      ),
    );
  }
  return output;
}

// 校速结果的统一入口：有 segments 走对齐时基，否则走锚点时基。
export function renderCalibrationRange(result, startFrame, endFrame) {
  const source = result.source ?? result.tracks?.[0];
  if (!source) throw new Error('校速结果缺少原始节目轨，无法按时间轴渲染片段。');
  if (result.segments) return renderSegmentRange(source, result.segments, startFrame, endFrame);
  return renderAnchorRange(source, result.anchors, startFrame, endFrame);
}

// 全长对齐渲染：帧数约定与 resample 一致（floor(末输出时钟)+1）。
export function resampleAligned(source, segments) {
  const lastOutput = segments.at(-1)?.out1 ?? 0;
  const count = Math.floor(lastOutput) + 1;
  return renderSegmentRange(source, segments, 0, count);
}

// 旧锚点时基的正映射：节目/锚点坐标 -> 输出时钟。
export function anchorProgramToOutput(anchors, input) {
  if (anchors.length < 2) return 0;
  if (input <= anchors[0].input) return anchors[0].output;
  const last = anchors.at(-1);
  if (input >= last.input) return last.output;
  let segment = 0;
  while (segment < anchors.length - 2 && input > anchors[segment + 1].input) segment++;
  const left = anchors[segment];
  const right = anchors[segment + 1];
  const width = right.input - left.input;
  const part = width === 0 ? 0 : Math.min(1, Math.max(0, (input - left.input) / width));
  const ratio = left.ratio + (right.ratio - left.ratio) * part;
  return left.output + (input - left.input) * (left.ratio + ratio) / 2;
}

// 把用户选的节目坐标区间换算成全长校速输出帧区间（统一两种时基）。
export function programRangeToOutput(result, programStart, programEnd) {
  const full = result.samples.length;
  if (result.segments) {
    return outputFrameRange(result.segments, programStart, programEnd, full);
  }
  const first = anchorProgramToOutput(result.anchors, programStart);
  const last = anchorProgramToOutput(result.anchors, programEnd);
  const start = Math.max(0, Math.min(full - 1, Math.floor(first)));
  const end = Math.max(start + 1, Math.min(full, Math.ceil(last)));
  return { start, end };
}

// 按 UI 输入的节目秒数取片段样值与输出帧范围（已按共同覆盖区/素材边界夹取）。
export function renderProgramSecondsSegment(result, startSeconds, endSeconds, rate) {
  const frames = result.source?.length ?? result.tracks?.[0]?.length ?? 0;
  const coverage = result.coverage;
  const minFrame = coverage ? coverage.programStart : 0;
  const maxFrame = coverage ? coverage.programEnd : frames - 1;
  let startFrame = Number.isFinite(startSeconds) ? startSeconds * rate : minFrame;
  let endFrame = Number.isFinite(endSeconds) ? endSeconds * rate : maxFrame;
  startFrame = Math.min(Math.max(startFrame, minFrame), maxFrame);
  endFrame = Math.min(Math.max(endFrame, minFrame), maxFrame);
  if (endFrame < startFrame) [startFrame, endFrame] = [endFrame, startFrame];
  const range = programRangeToOutput(result, startFrame, endFrame);
  const samples = renderCalibrationRange(result, range.start, range.end);
  return { samples, range, programStart: startFrame, programEnd: endFrame };
}

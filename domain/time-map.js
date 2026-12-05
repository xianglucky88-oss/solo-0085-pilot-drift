import { inputPosition } from './invert-map.js';

export function timeMap(track, frames) {
  const anchors = [{ input: 0, ratio: track[0].ratio, output: 0 }];
  for (const row of track) {
    if (row.center > 0 && row.center < frames - 1) anchors.push({ input: row.center, ratio: row.ratio });
  }
  anchors.push({ input: frames - 1, ratio: track.at(-1).ratio });
  for (let i = 1; i < anchors.length; i++) {
    const prev = anchors[i - 1], next = anchors[i];
    next.output = prev.output + (next.input - prev.input) * (prev.ratio + next.ratio) / 2;
  }
  return anchors;
}

// 用与 timeMap 相同的梯形积分，把节目时间轴上的位置换算成输出帧。
export function outputAtInput(anchors, input) {
  const position = Math.max(0, Math.min(anchors.at(-1).input, input));
  let index = 0;
  while (index < anchors.length - 2 && position > anchors[index + 1].input) index++;
  const left = anchors[index], right = anchors[index + 1];
  const span = right.input - left.input;
  if (!span) return left.output;
  const offset = position - left.input;
  const ratio = left.ratio + (right.ratio - left.ratio) * offset / span;
  return left.output + offset * (left.ratio + ratio) / 2;
}

// 从正在播放的输出帧回查对应的源样帧；反录素材的节目时间轴与源样帧方向相反。
export function sourceFrameAt(result, outputFrame) {
  const anchors = result.anchors;
  const frame = Math.max(0, Math.min(anchors.at(-1).output, outputFrame));
  let index = 0;
  while (index < anchors.length - 2 && frame > anchors[index + 1].output) index++;
  const left = anchors[index], right = anchors[index + 1];
  const coordinate = inputPosition(left, right, frame);
  return result.reversed ? result.inputFrames - 1 - coordinate : coordinate;
}

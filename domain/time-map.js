import { knotsOf, durationBetween } from './speed-track.js';

export function timeMap(track, frames) {
  const knots = knotsOf(track, frames).map(knot => ({ input: knot.input, ratio: knot.ratio, output: null }));
  knots[0].output = 0;
  for (let index = 1; index < knots.length; index++) {
    const previous = knots[index - 1], next = knots[index];
    next.output = previous.output + (next.input - previous.input) * (previous.ratio + next.ratio) / 2;
  }
  return knots;
}

// 原始帧位置在同一条时轴上的输出位置（输出时钟 = 带速积分，段内为二次曲线）。
export function outputPosition(track, frames, input) {
  return durationBetween(track, frames, 0, input);
}

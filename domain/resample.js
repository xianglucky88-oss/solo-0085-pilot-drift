import { inputPosition } from './invert-map.js';
import { linearSample } from './interpolate.js';

// 输出帧数覆盖到最后一个锚点的输出位置，末帧也要能反算回原始帧。
export function resample(source, anchors) {
  const output = new Float32Array(Math.floor(anchors.at(-1).output) + 1);
  let segment = 0;
  for (let frame = 0; frame < output.length; frame++) {
    while (segment < anchors.length - 2 && frame > anchors[segment + 1].output) segment++;
    output[frame] = linearSample(source, inputPosition(anchors[segment], anchors[segment + 1], frame));
  }
  return output;
}

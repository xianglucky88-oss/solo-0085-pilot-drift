import { writeWave } from './wave-write.js';

// 双轨交付：节目（左）与校速导频（右）来自同一次校速、同一条时基，帧数一致。
export function stereoDelivery(result) {
  if (result.samples.length !== result.pilotSamples.length) {
    throw new Error('双轨帧数不一致，无法保留同步关系。');
  }
  return writeWave(result.rate, [result.samples, result.pilotSamples]);
}

// 单轨交付：直接复用双轨中的节目样本数组，保证两种导出逐样帧相同。
export function monoDelivery(result) {
  return writeWave(result.rate, [result.samples]);
}

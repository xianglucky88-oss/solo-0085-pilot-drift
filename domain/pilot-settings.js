export const windowSeconds = .08;
export function validatePilot(rate, frequency) {
  if (!Number.isFinite(frequency) || frequency < 50 || frequency > 1000 || frequency > rate / 12) {
    throw new Error('导频须在 50–1000 Hz 内，且每周期至少有 12 个样帧。');
  }
}

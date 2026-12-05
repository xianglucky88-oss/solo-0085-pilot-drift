export const windowSeconds = .08;
export const defaultTolerance = .02;
export function validatePilot(rate, frequency) {
  if (!Number.isFinite(frequency) || frequency < 50 || frequency > 1000 || frequency > rate / 12) {
    throw new Error('导频须在 50–1000 Hz 内，且每周期至少有 12 个样帧。');
  }
}
export function validateTolerance(tolerance) {
  if (!Number.isFinite(tolerance) || tolerance <= 0 || tolerance > .2) {
    throw new Error('频率容差须为 0–20% 之间的正数。');
  }
}

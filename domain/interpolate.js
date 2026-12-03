export function linearSample(source, index) {
  const inRange = Math.min(source.length - 1, Math.max(0, index));
  const base = Math.floor(inRange);
  const ratio = inRange - base;
  return source[base] * (1 - ratio) + source[Math.min(base + 1, source.length - 1)] * ratio;
}

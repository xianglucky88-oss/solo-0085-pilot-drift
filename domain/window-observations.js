import { windowSeconds } from './pilot-settings.js';

function median(values) {
  const middle = Math.floor(values.length / 2);
  return values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
}

function cover(ranges, start, end) {
  const hits = ranges.filter(range => range.end > start && range.start < end);
  if (!hits.length) return [];
  return hits.map(range => ({ start: Math.max(start, range.start), end: Math.min(end, range.end) }));
}

export function windows(periods, length, rate, frequency, uncertain = []) {
  const stride = Math.round(rate * windowSeconds);
  const rows = [];
  let index = 0;
  for (let start = 0; start < length; start += stride) {
    const end = Math.min(start + stride, length);
    const speeds = [];
    while (index < periods.length && periods[index].mid < end) speeds.push(periods[index++].speed);
    speeds.sort((a,b) => a - b);
    const center = (start + end - 1) / 2;
    const target = Math.max(3, Math.floor((end - start) / rate * frequency * .55));
    const span = cover(uncertain, start, end);
    const covered = span.reduce((total, range) => total + range.end - range.start, 0);
    const reliable = speeds.length >= target && covered <= (end - start) * .25;
    const speed = reliable ? median(speeds) : null;
    const stable = speed !== null && speeds[Math.floor(.9 * (speeds.length - 1))] - speeds[Math.floor(.1 * (speeds.length - 1))] < .045;
    rows.push({ start, end, center, speed: stable ? speed : null, periods: speeds.length, uncertain: span });
  }
  return rows;
}

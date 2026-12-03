import { windowSeconds } from './pilot-settings.js';

function median(values) {
  const middle = Math.floor(values.length / 2);
  return values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
}

export function windows(periods, length, rate, frequency) {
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
    const speed = speeds.length >= target ? median(speeds) : null;
    const stable = speed !== null && speeds[Math.floor(.9 * (speeds.length - 1))] - speeds[Math.floor(.1 * (speeds.length - 1))] < .045;
    rows.push({ start, end, center, speed: stable ? speed : null, periods: speeds.length });
  }
  return rows;
}

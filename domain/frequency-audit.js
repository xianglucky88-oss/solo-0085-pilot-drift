import { windowSeconds, validateTolerance } from './pilot-settings.js';
import { crossings } from './crossings.js';
import { periods } from './periods.js';
import { inputPosition } from './invert-map.js';

function median(values) {
  const middle = Math.floor(values.length / 2);
  return values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
}

// 回查与某个校速后区间对应的原始导频：列出落在原始时基对应范围内的上升过零。
export function rawPilotEvidence(rawEdges, anchors, start, end) {
  const inputStart = inputPositionAt(anchors, start);
  const inputEnd = inputPositionAt(anchors, end);
  const edges = rawEdges.filter(edge => edge >= inputStart && edge <= inputEnd);
  return {
    inputStart, inputEnd,
    edges,
    count: edges.length,
    first: edges[0] ?? null,
    last: edges.at(-1) ?? null,
  };
}

// 输出样帧反查到原始输入帧（复用逆映射的逐段根公式，保持与重采样同一时基）。
function inputPositionAt(anchors, output) {
  let segment = 0;
  while (segment < anchors.length - 2 && output > anchors[segment + 1].output) segment++;
  return inputPosition(anchors[segment], anchors[segment + 1], output);
}

// 对即将交付的校速导频逐窗实测频率，并与原始导频的掉线/证据状态对照。
export function frequencyAudit(result, rawPilot, tolerance) {
  validateTolerance(tolerance);
  const { rate, frequency, anchors, pilotSamples } = result;
  const stride = Math.round(rate * windowSeconds);
  const observed = periods(crossings(pilotSamples), rate / frequency);
  const rawEdges = crossings(rawPilot);
  const rows = [];
  let index = 0;
  for (let start = 0; start < pilotSamples.length; start += stride) {
    const end = Math.min(start + stride, pilotSamples.length);
    const speeds = [];
    while (index < observed.length && observed[index].mid < end) speeds.push(observed[index++].speed);
    speeds.sort((a, b) => a - b);
    const target = Math.max(3, Math.floor((end - start) / rate * frequency * .55));
    const evidence = rawPilotEvidence(rawEdges, anchors, start, end);
    const row = {
      index: rows.length, start, end,
      periods: speeds.length,
      target,
      measuredSpeed: null,
      measuredFrequency: null,
      deviation: null,
      tolerance,
      outputDropout: speeds.length < target,
      rawDropout: evidence.count === 0,
      evidence,
      status: 'indeterminate',
      reason: '',
    };
    if (row.outputDropout) {
      row.reason = row.rawDropout ? '原始导频掉线，输出区间无足够周期证据。' : '输出区间可用周期不足，不能判定。';
    } else {
      row.measuredSpeed = median(speeds);
      row.measuredFrequency = row.measuredSpeed * frequency;
      row.deviation = row.measuredSpeed - 1;
      if (row.rawDropout) {
        row.status = 'indeterminate';
        row.reason = '原始导频在对应区间掉线，结果不能作为可靠判定。';
      } else if (Math.abs(row.deviation) > tolerance) {
        row.status = 'fail';
        row.reason = `实测 ${row.measuredFrequency.toFixed(2)} Hz，偏离标称 ${(row.deviation * 100).toFixed(2)}%，超出 ±${(tolerance * 100).toFixed(1)}% 容差。`;
      } else {
        row.status = 'pass';
        row.reason = `实测 ${row.measuredFrequency.toFixed(2)} Hz，偏离 ${(row.deviation * 100).toFixed(2)}%，在容差内。`;
      }
    }
    rows.push(row);
  }
  const summary = {
    tolerance,
    nominalFrequency: frequency,
    windows: rows.length,
    pass: rows.filter(row => row.status === 'pass').length,
    fail: rows.filter(row => row.status === 'fail').length,
    indeterminate: rows.filter(row => row.status === 'indeterminate').length,
  };
  return { summary, rows };
}

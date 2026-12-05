import { minimumRatio, maximumRatio } from './speed-track.js';

// 外部秒表锚点：每处给出原节目里的样帧和目标时间（秒）。
// 锚点用于校正导频积分得到的时轴，不替代导频观测本身。

const numberPattern = /-?\d+(?:\.\d+)?/g;

export function anchorLabel(entry, rate) {
  return `原节目 ${(entry.input / rate).toFixed(3)} 秒 → 目标 ${(entry.target / rate).toFixed(3)} 秒`;
}

export function anchorConflict(first, second, reason) {
  const error = new Error(`锚点冲突：${first.label} 与 ${second.label} ${reason}；已保留原来的导频校速结果。`);
  error.conflict = { first: first.label, second: second.label, firstAnchor: first.input ?? null, secondAnchor: second.input ?? null, line: [first.line, second.line].filter(Number.isInteger) };
  error.feasible = false;
  return error;
}

export function startLabel() { return '起点 0.000 秒 → 目标 0.000 秒'; }
export function endLabel(rate, frames) { return `终点 ${((frames - 1) / rate).toFixed(3)} 秒`; }

// 每行一处 “原节目秒 -> 目标秒”；空行与 # / // 注释忽略。
export function parseAnchors(text, rate, frames, tolerance = 1e-9) {
  const entries = [];
  for (const [line, source] of String(text ?? '').split(/\r?\n/).entries()) {
    const content = source.trim();
    if (!content || content.startsWith('#') || content.startsWith('//')) continue;
    const numbers = content.match(numberPattern);
    if (!numbers || numbers.length !== 2) throw new Error(`第 ${line + 1} 行锚点无法识别，应为“原节目秒 -> 目标秒”。`);
    const inputSeconds = Number(numbers[0]);
    const targetSeconds = Number(numbers[1]);
    if (!Number.isFinite(inputSeconds) || !Number.isFinite(targetSeconds) || inputSeconds < 0 || targetSeconds < 0) {
      throw new Error(`第 ${line + 1} 行锚点须使用非负秒数。`);
    }
    const input = Math.round(inputSeconds * rate);
    if (input > frames - 1) throw new Error(`第 ${line + 1} 行锚点超出节目长度。`);
    const target = targetSeconds * rate;
    entries.push({ input, target, targetSeconds, line, label: anchorLabel({ input, target }, rate) });
  }
  if (!entries.length) return { anchors: [], start: null, end: null };
  return resolveAnchors(entries, rate, frames, tolerance);
}

// 端点重复、同位置重复、目标时间倒退或到齐后带速为零都属于冲突：点名两处锚点。
export function resolveAnchors(entries, rate, frames, tolerance = 1e-9) {
  const sorted = [...entries].sort((left, right) => left.input - right.input || left.target - right.target);
  const start = { input: 0, target: 0, label: startLabel(), boundary: 'start' };
  const end = { input: frames - 1, target: null, label: endLabel(rate, frames), boundary: 'end' };
  // 先查位置与顺序，重复和倒退会点名最直接的两处。
  let previous = start;
  for (const entry of sorted) {
    entry.label = anchorLabel(entry, rate);
    if (entry.input <= 0) throw anchorConflict(start, entry, '与原节目起点重复（端点重复）');
    if (entry.input === previous.input) throw anchorConflict(previous, entry, '指向同一个原节目位置（端点重复）');
    if (entry.target <= previous.target + tolerance) throw anchorConflict(previous, entry, '目标时间没有随原节目位置递增（顺序冲突）');
    previous = entry;
  }
  // 再查带速：任何相邻两处都必须在允许区间内，否则无论怎样调速都到不齐。
  previous = start;
  for (const entry of sorted) {
    const needed = (entry.target - previous.target) / (entry.input - previous.input);
    if (needed > maximumRatio) throw anchorConflict(previous, entry, '所需带速超过允许区间（顺序冲突）');
    if (needed < minimumRatio) throw anchorConflict(previous, entry, '所需带速低于允许区间（顺序冲突）');
    previous = entry;
  }
  // 末帧允许一处理解为节目终点的核对位置；再出现一处就是端点重复。
  return { anchors: sorted, start, end };
}

// 锚点、起点与节目终点拼成带速分段的约束点。
export function anchorPoints(anchors, rate, frames) {
  const start = { input: 0, target: 0, label: startLabel(), boundary: 'start' };
  const points = [start, ...anchors];
  const final = anchors.at(-1)?.input === frames - 1 ? anchors.at(-1) : null;
  if (!final) points.push({ input: frames - 1, target: null, label: endLabel(rate, frames), boundary: 'end' });
  return points;
}

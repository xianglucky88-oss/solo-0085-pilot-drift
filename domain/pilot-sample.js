export const exampleTone = 400;
export function example(gap = true) {
  const rate = 16000;
  const voice = new Float32Array(rate * 3);
  const guide = new Float32Array(voice.length);
  let time = 0;
  for (let i = 0; i < voice.length; i++) {
    time += (1.035 + .07 * Math.sin(i / rate * 4)) / rate;
    const pause = gap && i > rate * 1.2 && i < rate * 1.42;
    guide[i] = pause ? 0 : .7 * Math.sin(time * 2 * Math.PI * exampleTone);
    voice[i] = .4 * Math.sin(time * 2 * Math.PI * 173) + .16 * Math.sin(time * 2 * Math.PI * 273);
  }
  return { rate, tracks: [voice, guide] };
}

// 三脉冲导频带：正常带序前慢后快，中段每圈都缺同一个脉冲。
// 反录版本把两条轨道整体倒序，正常的节目顺序要等判向后再翻回来。
export function directionExample(reversed = false) {
  const rate = 16000;
  const seconds = 3;
  const frames = rate * seconds;
  const voice = new Float32Array(frames);
  const guide = new Float32Array(frames);
  const clock = new Float64Array(frames);
  clock[0] = .37 / exampleTone;
  for (let i = 1; i < frames; i++) clock[i] = clock[i - 1] + (.92 + .16 * clock[i - 1] / seconds) / rate;
  for (let i = 0; i < frames; i++) {
    voice[i] = .4 * Math.sin(2 * Math.PI * 173 * clock[i]) + .16 * Math.sin(2 * Math.PI * 273 * clock[i]);
  }
  const period = 1 / exampleTone;
  const offsets = [0, 1 / 6, 1 / 2];
  // 只缺每圈的第一个脉冲，其余两个仍在，完整三脉冲周期因此不可得。
  const missing = [1.24, 1.48];
  for (let cycle = 0; cycle * period < clock.at(-1); cycle++) {
    const base = cycle * period;
    for (let slot = 0; slot < 3; slot++) {
      if (slot === 0 && base >= missing[0] && base < missing[1]) continue;
      const index = frameAt(clock, base + offsets[slot] * period);
      for (let k = 0; k < 5 && index + k < frames; k++) guide[index + k] += .7 * Math.sin(Math.PI * (k + .5) / 5);
    }
  }
  if (!reversed) return { rate, tracks: [voice, guide] };
  const reverse = track => {
    const copy = new Float32Array(frames);
    for (let i = 0; i < frames; i++) copy[i] = track[frames - 1 - i];
    return copy;
  };
  return { rate, tracks: [reverse(voice), reverse(guide)] };
}

function frameAt(clock, time) {
  let low = 0, high = clock.length - 1;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (clock[middle] < time) low = middle + 1; else high = middle;
  }
  return low;
}


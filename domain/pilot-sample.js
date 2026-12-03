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

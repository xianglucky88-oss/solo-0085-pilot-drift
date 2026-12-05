// A single reel that exercises every judgement the calibrator must make.
//
// Playback speed is expressed against the tape's own input frames, so the
// pilot's instantaneous frequency is nominal * speed. Programme audio rides the
// same speed curve, which is what makes corrected durations meaningful.
import { addCues } from './demo-tools.js';

export const reelHz = 400;

function ease(x) {
  return x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);
}

// True tape speed: steady, except for one real, multi-cycle speed change.
export function reelSpeed(t) {
  const start = 1.9, stop = 2.12, change = .16;
  if (t < start || t >= stop) return 1;
  const rise = Math.min(1, (t - start) / .02);
  const fall = Math.min(1, (stop - t) / .02);
  return 1 + change * Math.min(ease(rise), ease(fall));
}

export function reel() {
  const rate = 16000;
  const frames = rate * 3;
  const voice = new Float32Array(frames);
  const guide = new Float32Array(frames);
  let phase = 0;
  // Interference, part one: a burst of narrow needle spikes. A short median
  // window erases them, so the pilot's own crossings survive.
  const spikeStart = Math.round(rate * .82);
  const spikeStep = 34;
  const spikeCount = 8;
  // Interference, part two: broader Gaussian humps that survive the median pass
  // but are not at the pilot's phase, so the phase test rejects their edges.
  const humpStart = Math.round(rate * .45);
  const humpStep = 34;
  const humpCount = 10;
  // Real dropout with one complete but truncated pilot fragment inside it: whole
  // cycles, coherent phase, but far too few to say how many cycles were skipped.
  const holeStart = Math.round(rate * .90), holeEnd = Math.round(rate * 1.12);
  const snippetStart = Math.round(rate * 1.00), snippetEnd = Math.round(rate * 1.02);
  for (let i = 0; i < frames; i++) {
    const t = i / rate;
    phase += 2 * Math.PI * reelHz * reelSpeed(t) / rate;
    let pilot = .7 * Math.sin(phase);
    if (i >= snippetStart && i < snippetEnd) pilot = .45 * Math.sin(phase);
    else if (i >= holeStart && i < holeEnd) pilot = 0;
    voice[i] = .4 * Math.sin(phase * 173 / reelHz) + .16 * Math.sin(phase * 273 / reelHz);
    guide[i] = pilot;
    for (let k = 0; k < spikeCount; k++) {
      const center = spikeStart + k * spikeStep;
      const offset = i - center;
      if (offset >= -1 && offset <= 1) guide[i] += [.3, 1.6, .3][offset + 1];
    }
    for (let k = 0; k < humpCount; k++) {
      const center = humpStart + k * humpStep;
      const offset = i - center;
      if (offset >= -6 && offset <= 6) guide[i] += (k % 2 ? -1 : 1) * .9 * Math.exp(-(offset * offset) / 8);
    }
  }
  return { rate, tracks: [addCues(voice, rate, reelLandmarks()), guide], landmarks: reelLandmarks() };
}

// Two programme landmarks a listener can locate in both the raw and corrected
// takes. The corrected duration of a raw span is the integral of tape speed.
export function correctedSeconds(start, end) {
  let sum = 0;
  const step = 1e-4;
  for (let t = start; t < end; t += step) sum += reelSpeed(t) * Math.min(step, end - t);
  return sum;
}

export function reelLandmarks() {
  return [
    { start: .10, end: .70, seconds: correctedSeconds(.10, .70) },
    { start: 1.90, end: 2.30, seconds: correctedSeconds(1.90, 2.30) },
  ];
}

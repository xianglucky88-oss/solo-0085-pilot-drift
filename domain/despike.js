// Narrow-spike suppression on the pilot track.
//
// A short median window is much wider than an interference spike but still
// shorter than a pilot half-cycle, so it removes needle spikes while leaving the
// sinusoid intact. Edges found after this pass are the pilot's own zero
// crossings; edges that a spike invents disappear, while a genuine multi-cycle
// speed change keeps every crossing because it changes frequency, not shape.
function medianFilter(samples, width) {
  const half = (width - 1) / 2;
  const output = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const window = [];
    for (let j = -half; j <= half; j++) {
      window.push(samples[Math.max(0, Math.min(samples.length - 1, i + j))]);
    }
    window.sort((a, b) => a - b);
    output[i] = window[half];
  }
  return output;
}

// Keep the window shorter than a quarter period so the sinusoid is untouched.
export function despike(samples, expected) {
  const width = Math.max(3, 2 * Math.floor(expected / 12) + 1);
  return medianFilter(samples, width);
}

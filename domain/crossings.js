export function crossings(samples) {
  const edges = [];
  let armed = false;
  let candidate = null;
  for (let i = 1; i < samples.length; i++) {
    const previous = samples[i - 1], next = samples[i];
    if (next < -.04) { armed = true; candidate = null; }
    if (armed && previous <= 0 && next > 0) candidate = i - 1 - previous / (next - previous);
    if (armed && next > .04 && candidate !== null) {
      edges.push(candidate);
      candidate = null;
      armed = false;
    }
  }
  return edges;
}

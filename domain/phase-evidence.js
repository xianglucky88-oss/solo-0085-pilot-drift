// Local phase evidence for candidate pilot edges.
//
// A rising zero crossing of a clean pilot sits at a known phase of the local
// sinusoid: its quadrature fit over a short window is almost purely sinusoidal
// (quadrature part near zero) and its amplitude matches the surrounding pilot.
// Narrow interference spikes can cross zero early, but they do not share that
// phase or amplitude, so they can be told apart from complete pilot cycles.

function fitAt(samples, edge, omega) {
  const half = Math.max(2, Math.round((2 * Math.PI / omega) * .6));
  const center = Math.round(edge);
  const first = Math.max(0, center - half);
  const last = Math.min(samples.length - 1, center + half);
  let quadrature = 0, inPhase = 0, count = 0;
  for (let i = first; i <= last; i++) {
    const angle = omega * (i - edge);
    quadrature += samples[i] * Math.cos(angle);
    inPhase += samples[i] * Math.sin(angle);
    count++;
  }
  const power = Math.hypot(quadrature, inPhase);
  return {
    amplitude: count ? 2 * power / count : 0,
    quadrature: power ? Math.abs(quadrature) / power : 1,
    inPhase: power ? inPhase / power : 0,
  };
}

function median(values) {
  const middle = Math.floor(values.length / 2);
  return values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
}

export function vetEdges(samples, edges, expected) {
  const omega = 2 * Math.PI / expected;
  const fits = edges.map(edge => ({ edge, ...fitAt(samples, edge, omega) }));
  if (!fits.length) return { accepted: [], rejected: [] };
  const typical = median(fits.map(fit => fit.amplitude).sort((a, b) => a - b));
  const floor = Math.max(.025, typical * .35);
  const accepted = [], rejected = [];
  for (const fit of fits) {
    const coherent = fit.amplitude >= floor && fit.inPhase >= .7 && fit.quadrature <= .45;
    (coherent ? accepted : rejected).push(fit);
  }
  return { accepted, rejected };
}

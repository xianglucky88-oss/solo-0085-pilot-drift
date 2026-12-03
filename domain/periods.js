export function periods(edges, expected) {
  const observations = [];
  for (let i = 1; i < edges.length; i++) {
    const duration = edges[i] - edges[i - 1];
    if (duration >= expected / 1.2 && duration <= expected / .8) {
      observations.push({ mid: (edges[i] + edges[i - 1]) / 2, speed: expected / duration });
    }
  }
  return observations;
}

export function gapRuns(observations) {
  const gaps = [];
  for (let index = 0; index < observations.length;) {
    if (observations[index].speed !== null) { index++; continue; }
    const first = index;
    while (index < observations.length && observations[index].speed === null) index++;
    gaps.push({ first, after: index, start: observations[first].start, end: observations[index - 1].end });
  }
  return gaps;
}

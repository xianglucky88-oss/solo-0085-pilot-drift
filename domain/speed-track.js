import { gapRuns } from './gaps.js';

export function completeSpeeds(observations, gapWindows) {
  const track = observations.map(value => ({ ...value, mode: value.speed === null ? 'nominal' : 'measured', ratio: value.speed ?? 1 }));
  for (const gap of gapRuns(observations)) {
    const past = track[gap.first - 1];
    const future = track[gap.after];
    if (!past || !future || gap.after - gap.first > gapWindows) continue;
    for (let i = gap.first; i < gap.after; i++) {
      const part = (track[i].center - past.center) / (future.center - past.center);
      track[i] = { ...track[i], ratio: past.ratio + (future.ratio - past.ratio) * part, mode: 'bridged' };
    }
  }
  return track;
}

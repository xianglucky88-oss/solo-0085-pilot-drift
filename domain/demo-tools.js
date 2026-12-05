export const cueTone = 1000;
export const cueHalf = .006;
// Programme cue marks sit at exact input-frame positions, so a listener can
// locate where the landmark starts and stops on the tape.
export function addCues(track, rate, landmarks) {
  for (const mark of landmarks) {
    for (const point of [mark.start, mark.end]) {
      const center = Math.round(point * rate);
      for (let i = Math.max(0, center - rate * cueHalf); i < Math.min(track.length, center + rate * cueHalf); i++) {
        track[i] += .4 * Math.sin(2 * Math.PI * cueTone * (i - center) / rate) * (1 - Math.abs(i - center) / (rate * cueHalf));
      }
    }
  }
  return track;
}

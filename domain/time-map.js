export function timeMap(track, frames) {
  const anchors = [{ input: 0, ratio: track[0].ratio, output: 0 }];
  for (const row of track) {
    if (row.center > 0 && row.center < frames - 1) anchors.push({ input: row.center, ratio: row.ratio });
  }
  anchors.push({ input: frames - 1, ratio: track.at(-1).ratio });
  for (let i = 1; i < anchors.length; i++) {
    const prev = anchors[i - 1], next = anchors[i];
    next.output = prev.output + (next.input - prev.input) * (prev.ratio + next.ratio) / 2;
  }
  return anchors;
}

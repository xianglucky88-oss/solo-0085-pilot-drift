export function drawSpeed(canvas, track, selection, uncertain = []) {
  const { width, height } = canvas;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, width, height);
  const column = width / track.length;
  const frames = track.at(-1).end || 1;
  ctx.fillStyle = 'rgba(232, 175, 111, .16)';
  for (const range of uncertain) {
    const x = range.start / frames * width;
    ctx.fillRect(x, 0, Math.max(1, (range.end - range.start) / frames * width), height);
  }
  track.forEach((row, i) => {
    ctx.fillStyle = { measured: '#8cdbbf', bridged: '#e8af6f', nominal: '#e08384' }[row.mode];
    ctx.fillRect(i * column, (1.2 - row.ratio) * height / .4, Math.max(1, column - 1), 4);
    if (row.uncertain.length) {
      ctx.fillStyle = '#e8af6f';
      ctx.fillRect(i * column, height - 10, Math.max(1, column - 1), 6);
    }
  });
  ctx.strokeStyle = '#fff';
  ctx.strokeRect(selection * column, 1, column, height - 2);
}

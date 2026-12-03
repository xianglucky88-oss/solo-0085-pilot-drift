export function drawSpeed(canvas, track, selection) {
  const { width, height } = canvas;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, width, height);
  const column = width / track.length;
  track.forEach((row, i) => {
    ctx.fillStyle = { measured: '#8cdbbf', bridged: '#e8af6f', nominal: '#e08384' }[row.mode];
    ctx.fillRect(i * column, (1.2 - row.ratio) * height / .4, Math.max(1, column - 1), 4);
  });
  ctx.strokeStyle = '#fff';
  ctx.strokeRect(selection * column, 1, column, height - 2);
}

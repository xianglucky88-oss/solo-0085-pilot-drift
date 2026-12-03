import { byId } from './dom.js';
import { drawSpeed } from './speed-chart.js';

export function pilotInspector() {
  let current;
  const selector = byId('window');
  function draw() {
    const index = Number(selector.value);
    const row = current.track[index];
    const mode = { measured: '已锁定', bridged: '由两端桥接', nominal: '缺证据，按标称速度' }[row.mode];
    drawSpeed(byId('speed'), current.track, index);
    byId('evidence').textContent = `${(row.start / current.rate).toFixed(3)}–${(row.end / current.rate).toFixed(3)} 秒 · ${mode} · 速度 ${row.ratio.toFixed(4)} · 周期 ${row.periods} 个`;
  }
  selector.oninput = draw;
  byId('speed').onclick = event => {
    const bounds = event.currentTarget.getBoundingClientRect();
    selector.value = Math.max(0, Math.min(current.track.length - 1, Math.floor((event.clientX - bounds.left) / bounds.width * current.track.length)));
    draw();
  };
  return result => { current = result; selector.max = result.track.length - 1; selector.value = 0; draw(); };
}

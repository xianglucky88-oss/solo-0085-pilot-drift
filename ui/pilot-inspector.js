import { byId } from './dom.js';
import { drawSpeed } from './speed-chart.js';

function seconds(frames, rate) {
  return (frames / rate).toFixed(3);
}

function uncertainRanges(result) {
  return result.uncertain.map(range => `${seconds(range.start, result.rate)}–${seconds(range.end, result.rate)} 秒`);
}

export function pilotInspector() {
  let current;
  const selector = byId('window');
  function draw() {
    const index = Number(selector.value);
    const row = current.track[index];
    const mode = { measured: '已锁定', bridged: '由两端桥接', nominal: '缺证据，按标称速度' }[row.mode];
    drawSpeed(byId('speed'), current.track, index, current.uncertain);
    const unsure = row.uncertain.length ? ` · 周期数不确定 ${row.uncertain.map(range => `${seconds(range.start, current.rate)}–${seconds(range.end, current.rate)}`).join('、')}` : '';
    byId('evidence').textContent = `${seconds(row.start, current.rate)}–${seconds(row.end, current.rate)} 秒 · ${mode} · 速度 ${row.ratio.toFixed(4)} · 周期 ${row.periods} 个${unsure}`;
    byId('uncertainty').textContent = current.uncertain.length
      ? `周数无法判定：${uncertainRanges(current).join('；')}（按已有失锁规则处理，未计为实测速度）`
      : '没有周数无法判定的区间。';
    byId('evidence-summary').textContent = `抑制窄尖峰 ${current.spikes} 处 · 相位不符剔除 ${current.rejected} 个边沿 · 实测 ${current.track.filter(row => row.mode === 'measured').length} / 桥接 ${current.track.filter(row => row.mode === 'bridged').length} / 标称 ${current.track.filter(row => row.mode === 'nominal').length}`;
  }
  selector.oninput = draw;
  byId('speed').onclick = event => {
    const bounds = event.currentTarget.getBoundingClientRect();
    selector.value = Math.max(0, Math.min(current.track.length - 1, Math.floor((event.clientX - bounds.left) / bounds.width * current.track.length)));
    draw();
  };
  return result => { current = result; selector.max = result.track.length - 1; selector.value = 0; draw(); };
}

import { byId } from './dom.js';
import { drawSpeed } from './speed-chart.js';
import { outputAtInput, sourceFrameAt } from '../domain/time-map.js';

const labels = { forward: '正常带序', reverse: '反录带序（已翻正）' };

// 窗口按原 WAV 样帧排列；选窗后跳到该窗中心在校速节目里的位置，
// 播放时能从当下输出帧回查对应的源样帧。原声试听没有校速时基，不做映射。
export function pilotInspector(player, isCorrected = () => true) {
  let current;
  const selector = byId('window');

  function programFrame(row) {
    return current.reversed ? current.inputFrames - 1 - row.center : row.center;
  }

  function draw() {
    if (!current) return;
    const index = Number(selector.value);
    const row = current.track[index];
    const mode = { measured: '已锁定', bridged: '由两端桥接', nominal: '缺证据，按标称速度' }[row.mode];
    drawSpeed(byId('speed'), current.track, index);
    byId('evidence').textContent = `${(row.start / current.rate).toFixed(3)}–${(row.end / current.rate).toFixed(3)} 秒 · ${mode} · 速度 ${row.ratio.toFixed(4)} · 周期 ${row.periods} 个`;
    const output = player.position();
    if (!isCorrected()) {
      byId('source-frame').textContent = `正在听原声源样帧 ${Math.round(output)}`;
      return;
    }
    const source = Math.round(sourceFrameAt(current, output));
    byId('source-frame').textContent = `正在听输出帧 ${Math.round(output)} · 源样帧 ${source} · 源位置 ${(source / current.rate).toFixed(3)} 秒`;
  }

  selector.oninput = draw;
  byId('speed').onclick = event => {
    if (!current) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const index = Math.max(0, Math.min(current.track.length - 1, Math.floor((event.clientX - bounds.left) / bounds.width * current.track.length)));
    selector.value = index;
    draw();
    // 从该窗点跳听：目标为该窗中心在校速节目中的位置。
    player.seek(outputAtInput(current.anchors, programFrame(current.track[index])) / current.rate);
  };
  byId('audio').ontimeupdate = () => { if (current) draw(); };

  // 当前所选窗口中心在校速节目中的播放位置（秒）。
  function selectedSeconds() {
    if (!current) return 0;
    const row = current.track[Number(selector.value)];
    return outputAtInput(current.anchors, programFrame(row)) / current.rate;
  }

  return Object.assign(result => {
    current = result;
    selector.max = Math.max(0, result.track.length - 1);
    selector.value = 0;
    byId('direction').textContent = result.direction === 0
      ? '连续导频 · 按原方式校速'
      : `${labels[result.direction === -1 ? 'reverse' : 'forward']} · 每周期 ${(1 / result.periodSeconds).toFixed(0)} Hz`;
    draw();
  }, { selectedSeconds });
}

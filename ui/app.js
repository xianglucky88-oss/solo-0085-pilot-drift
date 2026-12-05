import { byId } from './dom.js';
import { notice, reportFailure } from './notice.js';
import { example, exampleTone, directionExample } from '../domain/pilot-sample.js';
import { calibrate } from '../domain/calibration.js';
import { describeCalibration } from '../domain/calibration-report.js';
import { readWave } from '../domain/wave-read.js';
import { pilotInspector } from './pilot-inspector.js';
import { attachCalibrationFiles } from './calibration-files.js';
import { audioPlayer } from './player.js';
import { waveform } from './waveform.js';
import { attachAudioFile } from './read-audio-file.js';

const player = audioPlayer(byId('audio'));
let correctedTake = false;
const inspect = pilotInspector(player, () => correctedTake);
let input = example(), result, inputName = '合成校速带';

// 判向失败时禁用该卷的校速试听与下载；原声试听不依赖校速结果。
function enable(ready) {
  for (const id of ['hear-raw', 'hear-corrected', 'listen-window', 'save', 'report']) byId(id).disabled = !ready;
}

function apply(source, name) {
  const next = calibrate(source, byId('frequency').valueAsNumber, byId('bridge').valueAsNumber);
  input = source;
  inputName = name;
  result = next;
  correctedTake = false;
  const report = describeCalibration(result);
  player.clear();
  enable(true);
  inspect(result);
  waveform(byId('raw'), input.tracks[0], '#87b7fd');
  waveform(byId('corrected'), result.samples, '#8cdbbf');
  byId('result').textContent = `${name} · ${report.inputFrames} → ${report.outputFrames} 帧 · 实测 ${report.measured} / 桥接 ${report.bridged} / 标称 ${report.nominal}`;
  byId('takes').textContent = `${name} · 校速后播放时间从零向前 · 实测 ${report.measured} 窗 / 桥接 ${report.bridged} 窗 / 标称 ${report.nominal} 窗`;
  notice('已更新校速结果。');
}

function reject(error) {
  // 判向失败时保留原输入与图，但不留可试听、可下载的结果。
  result = undefined;
  player.clear();
  enable(false);
  notice(error.message, true);
}

const cancel = attachAudioFile('file', (buffer, name) => apply(readWave(buffer), name));
byId('run').onclick = () => {
  try { apply(input, inputName); } catch (error) { reject(error); }
};
byId('demo').onclick = () => {
  try { cancel(); byId('frequency').value = exampleTone; apply(example(), '合成校速带'); } catch (error) { reject(error); }
};
byId('pulse-demo').onclick = () => {
  try { cancel(); byId('frequency').value = exampleTone; apply(directionExample(true), '反录脉冲带'); } catch (error) { reject(error); }
};
// 从所选窗点试听校速版：先播放，再跳到该窗中心在校速节目中的位置。
byId('listen-window').onclick = () => reportFailure(async () => {
  correctedTake = true;
  await player.play(result.samples, result.rate);
  player.seek(inspect.selectedSeconds());
});
byId('hear-raw').onclick = () => reportFailure(() => { correctedTake = false; return player.play(input.tracks[0], result.rate); });
byId('hear-corrected').onclick = () => reportFailure(() => { correctedTake = true; return player.play(result.samples, result.rate); });
attachCalibrationFiles(() => {
  if (!result) throw new Error('当前没有可导出的校速结果。');
  return result;
});
apply(input, inputName);

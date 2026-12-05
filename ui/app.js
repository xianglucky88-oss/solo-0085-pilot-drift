import { byId } from './dom.js';
import { notice, reportFailure } from './notice.js';
import { example, exampleTone } from '../domain/pilot-sample.js';
import { calibrate } from '../domain/calibration.js';
import { describeCalibration } from '../domain/calibration-report.js';
import { readWave } from '../domain/wave-read.js';
import { pilotInspector } from './pilot-inspector.js';
import { attachCalibrationFiles } from './calibration-files.js';
import { audioPlayer } from './player.js';
import { waveform } from './waveform.js';
import { attachAudioFile } from './read-audio-file.js';

const player = audioPlayer(byId('audio'));
const inspect = pilotInspector();
let input = example(), result, inputName = '合成校速带';

function anchorText(report) {
  if (!report.aligned.length) return '未填写秒表锚点，时轴完全来自导频。';
  return `秒表锚点 ${report.aligned.length} 处，已让输出时轴经过每处：${report.aligned
    .map(anchor => `原节目 ${anchor.inputSeconds.toFixed(3)} 秒 → 目标 ${anchor.targetSeconds.toFixed(3)} 秒（偏差 ${anchor.errorFrames.toFixed(2)} 帧）`).join('；')}。`;
}

function show(next, report, note) {
  result = next;
  player.clear();
  inspect(result);
  waveform(byId('raw'), input.tracks[0], '#87b7fd');
  waveform(byId('corrected'), result.samples, '#8cdbbf');
  byId('result').textContent = `${inputName} · ${report.inputFrames} → ${report.outputFrames} 帧 · 实测 ${report.measured} / 桥接 ${report.bridged} / 标称 ${report.nominal}`;
  byId('anchor-evidence').textContent = note ?? anchorText(report);
}

function apply(source, name) {
  try {
    const next = calibrate(source, byId('frequency').valueAsNumber, byId('bridge').valueAsNumber, byId('anchors').value);
    input = source;
    inputName = name;
    show(next, describeCalibration(next));
    notice('已更新校速结果。');
    return true;
  } catch (error) {
    // 锚点冲突时保留原来的导频校速结果：不导出看起来对齐却拉坏节目音调的版本。
    const kept = error.result;
    if (kept) {
      input = source;
      inputName = name;
      show(kept, describeCalibration(kept),
        `锚点冲突（${error.conflict?.first ?? '起点'} / ${error.conflict?.second ?? '终点'}），已保留导频校速结果，未按锚点导出。`);
    }
    notice(error.message, true);
    return false;
  }
}

const cancel = attachAudioFile('file', (buffer, name) => apply(readWave(buffer), name));
byId('run').onclick = () => apply(input, inputName);
byId('demo').onclick = () => reportFailure(() => {
  cancel();
  byId('frequency').value = exampleTone;
  byId('anchors').value = '';
  apply(example(), '合成校速带');
});
byId('clear-anchors').onclick = () => { byId('anchors').value = ''; apply(input, inputName); };
byId('hear-raw').onclick = () => reportFailure(() => player.play(input.tracks[0], result.rate));
byId('hear-corrected').onclick = () => reportFailure(() => player.play(result.samples, result.rate));
attachCalibrationFiles(() => result);
apply(input, inputName);

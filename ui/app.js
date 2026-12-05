import { byId } from './dom.js';
import { notice, reportFailure } from './notice.js';
import { example, exampleTone } from '../domain/pilot-sample.js';
import { calibrate } from '../domain/calibration.js';
import { describeCalibration } from '../domain/calibration-report.js';
import { readWave } from '../domain/wave-read.js';
import { frequencyAudit } from '../domain/frequency-audit.js';
import { defaultTolerance } from '../domain/pilot-settings.js';
import { pilotInspector } from './pilot-inspector.js';
import { attachCalibrationFiles } from './calibration-files.js';
import { audioPlayer } from './player.js';
import { waveform } from './waveform.js';
import { attachAudioFile } from './read-audio-file.js';
import { auditPanel } from './audit-panel.js';

const player = audioPlayer(byId('audio'));
const inspect = pilotInspector();
let input = example(), result, inputName = '合成校速带';

function readTolerance() {
  const value = byId('tolerance').valueAsNumber;
  return Number.isFinite(value) && value > 0 ? value / 100 : defaultTolerance;
}

// 仅重算频率核查：切换容差不需要重新重采样两轨。
function runAudit() {
  const audit = frequencyAudit(result, input.tracks[1], readTolerance());
  result.audit = audit;
  auditView.render(audit, result.rate);
}

function apply(source, name) {
  const next = calibrate(source, byId('frequency').valueAsNumber, byId('bridge').valueAsNumber);
  input = source;
  inputName = name;
  result = next;
  const report = describeCalibration(result);
  player.clear();
  inspect.render(result);
  runAudit();
  waveform(byId('raw'), input.tracks[0], '#87b7fd');
  waveform(byId('corrected'), result.samples, '#8cdbbf');
  waveform(byId('corrected-pilot'), result.pilotSamples, '#e8af6f');
  byId('result').textContent = `${name} · ${report.inputFrames} → ${report.outputFrames} 帧 · 实测 ${report.measured} / 桥接 ${report.bridged} / 标称 ${report.nominal}`;
  notice('已更新校速结果，节目与导频已按同一时基校速。');
}

const auditView = auditPanel({
  onSelect(row) {
    // 回查与该校速区间对应的原始导频观察窗，速度图同步定位。
    inspect.selectInputFrame(row.evidence.inputStart);
  },
  onReplay(row) {
    reportFailure(() => player.playRange(result.samples, result.rate, row.start, row.end));
  },
});

const cancel = attachAudioFile('file', (buffer, name) => apply(readWave(buffer), name));
byId('run').onclick = () => reportFailure(() => apply(input, inputName));
byId('demo').onclick = () => reportFailure(() => { cancel(); byId('frequency').value = exampleTone; apply(example(), '合成校速带'); });
byId('audit-apply').onclick = () => reportFailure(runAudit);
byId('hear-raw').onclick = () => reportFailure(() => player.play(input.tracks[0], result.rate));
byId('hear-corrected').onclick = () => reportFailure(() => player.play(result.samples, result.rate));
byId('hear-pilot').onclick = () => reportFailure(() => player.play(result.pilotSamples, result.rate));
attachCalibrationFiles(() => result);
apply(input, inputName);

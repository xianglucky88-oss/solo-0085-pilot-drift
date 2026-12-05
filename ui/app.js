import { byId } from './dom.js';
import { notice, reportFailure } from './notice.js';
import { example, exampleTone } from '../domain/pilot-sample.js';
import { reel, reelHz } from '../domain/reel-sample.js';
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

function apply(source, name) {
  const next = calibrate(source, byId('frequency').valueAsNumber, byId('bridge').valueAsNumber);
  input = source;
  inputName = name;
  result = next;
  const report = describeCalibration(result);
  player.clear();
  inspect(result);
  waveform(byId('raw'), input.tracks[0], '#87b7fd');
  waveform(byId('corrected'), result.samples, '#8cdbbf');
  byId('result').textContent = `${name} · ${report.inputFrames} → ${report.outputFrames} 帧 · 实测 ${report.measured} / 桥接 ${report.bridged} / 标称 ${report.nominal}`;
  notice('已更新校速结果。');
}

const cancel = attachAudioFile('file', (buffer, name) => apply(readWave(buffer), name));
byId('run').onclick = () => reportFailure(() => apply(input, inputName));
byId('demo').onclick = () => reportFailure(() => { cancel(); byId('frequency').value = exampleTone; apply(example(), '合成校速带'); });
byId('case').onclick = () => reportFailure(() => { cancel(); byId('frequency').value = reelHz; apply(reel(), '干扰校速带'); });
byId('hear-raw').onclick = () => reportFailure(() => player.play(input.tracks[0], result.rate));
byId('hear-corrected').onclick = () => reportFailure(() => player.play(result.samples, result.rate));
attachCalibrationFiles(() => result);
apply(input, inputName);

import { byId } from './dom.js';
import { notice, reportFailure } from './notice.js';
import { example, exampleTone } from '../domain/pilot-sample.js';
import { pulseCalibrationExample, programReelExample } from '../domain/pulse-calibration.js';
import { calibrate } from '../domain/calibration.js';
import { calibrateWithCalibration } from '../domain/aligned-calibration.js';
import { alignCalibration } from '../domain/channel-alignment.js';
import { describeCalibration } from '../domain/calibration-report.js';
import { readWave } from '../domain/wave-read.js';
import { writeWave } from '../domain/wave-write.js';
import { download } from './download.js';
import { renderProgramSecondsSegment } from '../domain/segment-render.js';
import { renderAlignment } from './alignment-panel.js';
import { pilotInspector } from './pilot-inspector.js';
import { attachCalibrationFiles } from './calibration-files.js';
import { audioPlayer } from './player.js';
import { waveform } from './waveform.js';
import { attachAudioFile } from './read-audio-file.js';

const player = audioPlayer(byId('audio'));
const inspect = pilotInspector();
let input = example(), result, inputName = '合成校速带';
// calibration = { input: 校准片 WAV 同形对象, alignment }；为空时走旧的同相校速。
let calibration = null;

const frequencyValue = () => byId('frequency').valueAsNumber;
const bridgeValue = () => byId('bridge').valueAsNumber;

function syncSegmentInputs() {
  if (!result) return;
  const rate = result.rate;
  const coverage = result.coverage;
  const startSeconds = coverage ? coverage.programStart / rate : 0;
  const endSeconds = coverage
    ? coverage.programEnd / rate
    : (result.source?.length ?? input.tracks[0].length - 1) / rate;
  const start = byId('seg-start');
  const end = byId('seg-end');
  start.value = startSeconds.toFixed(3);
  end.value = Math.min(startSeconds + 1, endSeconds).toFixed(3);
}

function updateSegmentInfo() {
  if (!result) return null;
  const segment = renderProgramSecondsSegment(
    result,
    byId('seg-start').valueAsNumber,
    byId('seg-end').valueAsNumber,
    result.rate,
  );
  byId('segment-info').textContent =
    `节目 ${(segment.programStart / result.rate).toFixed(3)}–${(segment.programEnd / result.rate).toFixed(3)} 秒 → 校速输出帧 ${segment.range.start}–${segment.range.end}（${segment.samples.length} 样）。`
    + '片段沿用同一次标定与全长校速时间轴即时渲染，与日后从全长版截出的相同样帧逐样一致。';
  return segment;
}

function apply(source, name) {
  const next = calibration
    ? calibrateWithCalibration(source, calibration.input, frequencyValue(), bridgeValue())
    : calibrate(source, frequencyValue(), bridgeValue());
  input = source;
  inputName = name;
  result = next;
  const report = describeCalibration(result);
  player.clear();
  inspect(result);
  waveform(byId('raw'), input.tracks[0], '#87b7fd');
  waveform(byId('corrected'), result.samples, '#8cdbbf');
  const alignment = result.alignment ?? calibration?.alignment ?? null;
  renderAlignment(byId('alignment'), alignment, result.rate);
  byId('result').textContent = `${name} · ${report.inputFrames} → ${report.outputFrames} 帧 · 实测 ${report.measured} / 桥接 ${report.bridged} / 标称 ${report.nominal}`
    + (result.appliedShift ? ` · 已对齐时差 ${result.appliedShift.toFixed(3)} 帧` : '');
  syncSegmentInputs();
  updateSegmentInfo();
  if (result.warning) notice(result.warning, true);
  else notice(calibration ? '已按校准片对准并更新校速结果。' : '已更新校速结果。');
}

const cancelFile = attachAudioFile('file', (buffer, name) => apply(readWave(buffer), name));
attachAudioFile('cal-file', buffer => {
  const calInput = readWave(buffer);
  const alignment = alignCalibration(calInput);
  calibration = { input: calInput, alignment };
  renderAlignment(byId('alignment'), alignment, calInput.rate);
  notice(
    alignment.status === 'aligned'
      ? `校准片对准完成：${alignment.leader === 'program' ? '节目轨领先' : alignment.leader === 'pilot' ? '导频轨领先' : '两路同相'}，时差 ${alignment.programShift.toFixed(3)} 帧。现在载入节目带即按此标定校速。`
      : alignment.warning ?? alignment.reason ?? '校准片未能可靠对准，将按无时差结果处理。',
    alignment.status !== 'aligned',
  );
});

byId('run').onclick = () => reportFailure(() => apply(input, inputName));
byId('demo').onclick = () => reportFailure(() => {
  cancelFile();
  calibration = null;
  renderAlignment(byId('alignment'), null);
  byId('frequency').value = exampleTone;
  apply(example(), '合成校速带');
});
byId('cal-demo').onclick = () => reportFailure(() => {
  const calInput = pulseCalibrationExample({ programShift: -0.5 });
  const alignment = alignCalibration(calInput);
  calibration = { input: calInput, alignment };
  renderAlignment(byId('alignment'), alignment, calInput.rate);
  notice('已载入合成校准片：节目轨先到半帧，两路音量不同，导频路多录一次触发，仍应精确对准。');
});
byId('align-demo').onclick = () => reportFailure(() => {
  byId('frequency').value = exampleTone;
  const calInput = pulseCalibrationExample({ programShift: -55 });
  const alignment = alignCalibration(calInput);
  calibration = { input: calInput, alignment };
  const program = programReelExample({ seconds: 3, programShift: -55, changeFrame: 400 });
  apply(program, '合成对准节目带（跨覆盖起点周期与附近变速）');
});
byId('hear-raw').onclick = () => reportFailure(() => player.play(input.tracks[0], result ? result.rate : input.rate));
byId('hear-corrected').onclick = () => reportFailure(() => player.play(result.samples, result.rate));
byId('seg-start').oninput = () => reportFailure(() => updateSegmentInfo());
byId('seg-end').oninput = () => reportFailure(() => updateSegmentInfo());
byId('hear-segment').onclick = () => reportFailure(async () => {
  const segment = updateSegmentInfo();
  if (segment) await player.play(segment.samples, result.rate);
});
byId('save-segment').onclick = () => reportFailure(() => {
  const segment = updateSegmentInfo();
  if (!segment) return;
  download('pilot-segment.wav', writeWave(result.rate, [segment.samples]), 'audio/wav');
  notice('已导出核带片段 WAV：样帧与全长校速版同时间轴一致。');
});
attachCalibrationFiles(() => result);
apply(input, inputName);

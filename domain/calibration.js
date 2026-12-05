import { observePilot } from './pilot-track.js';
import { completeSpeeds } from './speed-track.js';
import { timeMap } from './time-map.js';
import { resample } from './resample.js';
import { readPilotDirection, periodicObservations } from './direction.js';
import { windows } from './window-observations.js';

function validateInput(input, frequency, gapWindows) {
  const { rate, tracks } = input;
  if (tracks.length !== 2 || tracks[0].length !== tracks[1].length || tracks[0].length < rate / 5) {
    throw new Error('需要至少 0.2 秒的双声道 PCM。');
  }
  if (!Number.isInteger(gapWindows) || gapWindows < 0 || gapWindows > 10) throw new Error('桥接窗口数须为 0–10 的整数。');
  return rate;
}

function continuousResult(input, frequency, gapWindows, rate) {
  const observed = observePilot(input.tracks[1], rate, frequency);
  if (observed.every(row => row.speed === null)) throw new Error('没有可靠的导频窗口。');
  const track = completeSpeeds(observed, gapWindows);
  const anchors = timeMap(track, input.tracks[0].length);
  return {
    rate, frequency, gapWindows, track, anchors,
    samples: resample(input.tracks[0], anchors),
    direction: 0, reversed: false, inputFrames: input.tracks[0].length,
    periodSeconds: 1 / frequency, pilotDirection: null,
  };
}

// 反录素材：节目按正常带序翻正后再校速。观察窗与实测周期都按原 WAV 样帧排列，
// 只有时基锚点翻到节目样帧上；每个完整三脉冲周期按整圈时长贡献一个实测速度。
function periodicResult(input, frequency, gapWindows, rate, direction) {
  const frames = input.tracks[0].length;
  const reversed = direction.direction === -1;
  let source = input.tracks[0];
  if (reversed) {
    source = new Float32Array(frames);
    for (let i = 0; i < frames; i++) source[i] = input.tracks[0][frames - 1 - i];
  }
  const observations = periodicObservations(direction.triads, direction.expected);
  if (!observations.length) throw new Error('没有可靠的导频窗口。');
  const track = completeSpeeds(windows(observations, frames, rate, frequency), gapWindows);
  // WAV 样帧 → 节目样帧；正序时二者相同。窗口中心对称落在两个样帧之间，翻正后保持在同一半帧上。
  const program = reversed
    ? track.map(row => ({ ...row, center: frames - 1 - row.center })).sort((a, b) => a.center - b.center)
    : track;
  const anchors = timeMap(program, frames);
  return {
    rate, frequency, gapWindows, track, anchors,
    samples: resample(source, anchors),
    direction: direction.direction, reversed, inputFrames: frames,
    periodSeconds: direction.expected / rate, pilotDirection: direction,
  };
}

export function calibrate(input, frequency, gapWindows) {
  const rate = validateInput(input, frequency, gapWindows);
  const direction = readPilotDirection(input.tracks[1], rate, frequency);
  if (direction.mode === 'periodic') return periodicResult(input, frequency, gapWindows, rate, direction);
  // 全卷只能听到等间隔脉冲，或前后两端证据相反：不给出校速结果。
  if (direction.mode === 'ambiguous') {
    const reason = direction.reason === 'conflict'
      ? '导频前后两端各有可靠完整周期，但给出的走带方向相反。'
      : direction.reason === 'even'
        ? '全卷导频脉冲等间隔，缺少三脉冲周期形态。'
        : '导频脉冲未能凑出一个完整三脉冲周期。';
    throw new Error(`无法确认走带方向。${reason}`);
  }
  // 连续导频（含无脉冲素材）仍按原来的方式校速。
  return continuousResult(input, frequency, gapWindows, rate);
}

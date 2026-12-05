import { observePilot } from './pilot-track.js';
import { completeSpeeds } from './speed-track.js';
import { timeMap } from './time-map.js';
import { resample } from './resample.js';

export function calibrate(input, frequency, gapWindows) {
  const { rate, tracks } = input;
  if (tracks.length !== 2 || tracks[0].length !== tracks[1].length || tracks[0].length < rate / 5) {
    throw new Error('需要至少 0.2 秒的双声道 PCM。');
  }
  if (!Number.isInteger(gapWindows) || gapWindows < 0 || gapWindows > 10) throw new Error('桥接窗口数须为 0–10 的整数。');
  const observed = observePilot(tracks[1], rate, frequency);
  if (observed.every(row => row.speed === null)) throw new Error('没有可靠的导频窗口。');
  const track = completeSpeeds(observed, gapWindows);
  const anchors = timeMap(track, tracks[0].length);
  // 两轨共用同一条校正时基与同一逆映射，保证等长并保留原始同步关系。
  const samples = resample(tracks[0], anchors);
  const pilotSamples = resample(tracks[1], anchors);
  return { rate, frequency, gapWindows, track, anchors, samples, pilotSamples };
}

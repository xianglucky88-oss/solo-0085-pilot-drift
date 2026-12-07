// 双导频换频校准编排：检测 -> 判定融合 -> 单一时轴积分 -> 重采样。
// 输出在整条时轴上只走一遍，换频通过交叉淡化融入同一条带速轨，本身不制造速度跳变。

import { validatePilot } from './pilot-settings.js';
import { detectPilot } from './pilot-detector.js';
import { labelPilots } from './label-pilots.js';
import { smoothFallback } from './fallback-continuity.js';
import { timeMap } from './time-map.js';
import { resample } from './resample.js';

export function calibrateDual(input, pilotA, pilotB, switchWindow) {
  const { rate, tracks } = input;
  if (tracks.length !== 2 || tracks[0].length !== tracks[1].length || tracks[0].length < rate / 5) {
    throw new Error('需要至少 0.2 秒的双声道 PCM。');
  }
  validatePilot(rate, pilotA);
  validatePilot(rate, pilotB);
  if (pilotA === pilotB) throw new Error('两种标称导频频率必须不同。');
  const duration = tracks[0].length / rate;
  const [winFrom, winTo] = switchWindow;
  if (!(Number.isFinite(winFrom) && Number.isFinite(winTo)) || winFrom < 0 || winTo > duration || winFrom >= winTo) {
    throw new Error('换频区间须落在录音时长内，且为有效的 [起, 止)。');
  }

  const detA = detectPilot(tracks[1], rate, pilotA);
  const detB = detectPilot(tracks[1], rate, pilotB);
  const labeled = labelPilots(detA, detB, switchWindow);

  if (!labeled.some(row => row.mode === 'measured' || row.mode === 'bridged')) {
    throw new Error('没有可靠的导频窗口，无法校准。');
  }

  // 时轴使用连续化后的带速轨（回退段标记保留，但不制造跳变）；labeled 保留原始判定。
  const track = smoothFallback(labeled);
  const anchors = timeMap(track, tracks[0].length);
  const samples = resample(tracks[0], anchors);

  return {
    rate,
    pilotA,
    pilotB,
    switchWindow,
    detA,
    detB,
    labeled,
    track,
    anchors,
    samples
  };
}

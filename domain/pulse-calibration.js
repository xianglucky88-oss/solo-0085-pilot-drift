// 校准片与对准节目带的内置合成素材（与 tools/demo、test 共用）。
//
// 校准片：同一串非等间隔脉冲分别送入左右两路。两路脉冲波形一致、音量可
// 不同，某一路可多录一次触发；两路之间只有固定亚帧时差。
// 符号约定与 channel-alignment.js 相同：programShift s = E_节目(左) - E_导频(右)，
// 右路脉冲中心 = 主脉冲时刻 T - s（s<0 表示节目轨先到，导频路多了延迟）。
//
// 节目带：左声道是按同一变速曲线 warp 的节目（含一个可定位的标记猝发），
// 并按 s 把节目内容放到节目坐标 L[l] = voiceBase[l - s]；右声道是同一条
// 变速曲线驱动的导频。这样标记在全长校速输出中的理论位置就是它的标称帧。

import { linearSample } from './interpolate.js';

// 16 kHz 下的非等间隔脉冲间隔（帧），换算成秒以适配任意采样率。
export const pulseIntervalsSeconds = [
  900, 1700, 1200, 2600, 1100, 1900, 1400, 2300, 1000, 1600, 2100, 1300,
].map(frames => frames / 16000);

export function pulseKernel(x, shape, rate) {
  if (shape === 'click') return Math.exp(-(x * x) / (2 * 0.8 * 0.8));
  if (shape === 'gauss') return Math.exp(-(x * x) / (2 * 1.5 * 1.5));
  // blip：高斯包络的 1600 Hz 正弦猝发，默认形状。
  const envelope = Math.exp(-(x * x) / (2 * 5 * 5));
  return envelope * Math.sin(2 * Math.PI * 1600 * x / rate);
}

function renderPulseChannel(length, centers, gain, shape, rate) {
  const samples = new Float32Array(length);
  for (const center of centers) {
    for (let i = 0; i < length; i++) {
      samples[i] += gain * pulseKernel(i - center, shape, rate);
    }
  }
  return samples;
}

// 生成校准片。options:
//   rate, programShift（帧，默认 -0.5：节目先到半帧的对照）,
//   programGain/pilotGain（音量不同）, shape,
//   extra: null | { channel: 'pilot'|'program', afterIndex, fraction }
export function pulseCalibrationExample(options = {}) {
  const {
    rate = 16000,
    programShift = -0.5,
    programGain = 0.9,
    pilotGain = 0.18,
    shape = 'blip',
    intervals = pulseIntervalsSeconds,
    startSeconds = 0.03,
    padSeconds = 0.15,
    extra = { channel: 'pilot', afterIndex: 5, fraction: 0.4 },
  } = options;

  const baseTimes = [];
  let cursor = startSeconds * rate;
  for (const intervalSeconds of intervals) {
    baseTimes.push(cursor);
    cursor += intervalSeconds * rate;
  }
  baseTimes.push(cursor); // 每个间隔一串脉冲，末脉冲落在最后一个间隔终点
  const masterTimes = [...baseTimes];
  const extraInfo = extra ? { ...extra } : null;
  if (extra) {
    const after = Math.min(extra.afterIndex, baseTimes.length - 2);
    const inserted = baseTimes[after] + (baseTimes[after + 1] - baseTimes[after]) * extra.fraction;
    masterTimes.splice(after + 1, 0, inserted);
    extraInfo.time = inserted;
  }

  const length = Math.ceil(cursor + rate * padSeconds);
  // 多录的触发只出现在指定一路：从另一路的时间表里去掉该插入脉冲。
  const extraTime = extraInfo?.time ?? null;
  const isExtra = time => extraTime !== null && Math.abs(time - extraTime) < 1e-6;
  const programTimes = extra && extra.channel === 'program' ? masterTimes : masterTimes.filter(t => !isExtra(t));
  const pilotTimes = extra && extra.channel === 'pilot' ? masterTimes : masterTimes.filter(t => !isExtra(t));
  // 左（节目通路）脉冲中心 = 主时刻 T；右（导频通路）中心 = T - s
  // （s = E_program - E_pilot，故 E_pilot = E_program - s）。
  const programCenters = programTimes.map(t => t);
  const pilotCenters = pilotTimes.map(t => t - programShift);

  const tracks = [
    renderPulseChannel(length, programCenters, programGain, shape, rate),
    renderPulseChannel(length, pilotCenters, pilotGain, shape, rate),
  ];
  return {
    rate,
    tracks,
    truth: {
      programShift,
      pilotDelay: -programShift,
      leader: Math.abs(programShift) < 1e-9 ? 'same' : programShift < 0 ? 'program' : 'pilot',
      pulseTimes: masterTimes,
      extra: extraInfo,
      intervalsSeconds: intervals,
    },
  };
}

// 故意歧义的校准片：导频路比节目路多一个末尾触发，而脉冲串是等周期的。
// 时差 d 与 d+P 都能让全部节目脉冲（n 个）在导频路的 n+1 个周期脉冲中
// 找到零残差对应，两个时差同样说得通。
export function ambiguousCalibrationExample(options = {}) {
  const { rate = 16000, programShift = 0.5, periodFrames = 1000, pulses = 8 } = options;
  const times = Array.from({ length: pulses }, (_, k) => 400 + k * periodFrames);
  // 导频路在末尾多录一次触发（周期串多一个脉冲）。
  const pilotTimes = [...times, times.at(-1) + periodFrames];
  const length = Math.ceil(pilotTimes.at(-1) + rate * 0.2);
  const shape = 'gauss';
  const tracks = [
    renderPulseChannel(length, times, 0.85, shape, rate),
    renderPulseChannel(length, pilotTimes.map(t => t - programShift), 0.3, shape, rate),
  ];
  return {
    rate,
    tracks,
    truth: {
      programShift,
      alternativeShift: programShift - periodFrames, // d+P 对应 s-P
      periodFrames,
      pulses,
    },
  };
}

// 已知变速曲线：u 为导频/基坐标帧，返回瞬时播放速度比。
export function boundarySpeedProfile(u, { changeFrame = 400, before = 1, after = 1.12, rampFrames = 24 } = {}) {
  if (u <= changeFrame) return before;
  if (u >= changeFrame + rampFrames) return after;
  const part = (u - changeFrame) / rampFrames;
  return before + (after - before) * part;
}

// 生成带标记的对准节目带。
// options: rate, seconds, frequency, programShift, speed（变速函数或预设名）,
//          changeFrame, markerNominalFrame（标称时间轴上的标记帧）, markerHz。
export function programReelExample(options = {}) {
  const {
    rate = 16000,
    seconds = 3,
    frequency = 400,
    programShift = -55,
    speed = 'boundary',
    changeFrame = 400,
    markerNominalFrame = 1200,
    markerHz = 2200,
    markerLength = 24,
    markerKind = 'burst',
    tones = true,
  } = options;

  const frames = Math.round(rate * seconds);
  const speedAt = typeof speed === 'function'
    ? speed
    : speed === 'constant'
      ? () => 1
      : u => boundarySpeedProfile(u, { changeFrame });

  // 积分标称位置 T[i] = ∫ v du（帧），用相邻速度梯形近似。
  const nominalPosition = new Float64Array(frames);
  let integrated = 0;
  let previousSpeed = speedAt(0);
  for (let i = 0; i < frames; i++) {
    nominalPosition[i] = integrated;
    const currentSpeed = speedAt(i);
    integrated += (previousSpeed + currentSpeed) / 2;
    previousSpeed = currentSpeed;
  }
  const nominalLength = Math.ceil(integrated) + rate;

  // 标称节目：两个稳定乐音 + 一个可定位的标记（测试可关乐音只留标记）。
  const nominal = new Float32Array(nominalLength);
  if (tones) {
    for (let t = 0; t < nominalLength; t++) {
      const secondsAt = t / rate;
      nominal[t] = 0.32 * Math.sin(2 * Math.PI * 173 * secondsAt)
        + 0.14 * Math.sin(2 * Math.PI * 273 * secondsAt);
    }
  }
  if (markerKind === 'impulse') {
    if (markerNominalFrame >= 0 && markerNominalFrame < nominalLength) {
      nominal[markerNominalFrame] += 1;
    }
  } else {
    for (let k = 0; k < markerLength; k++) {
      const t = markerNominalFrame + k - markerLength / 2;
      if (t < 0 || t >= nominalLength) continue;
      const window = Math.sin(Math.PI * (k + 0.5) / markerLength);
      nominal[Math.round(t)] += 0.9 * window * Math.sin(2 * Math.PI * markerHz * k / rate);
    }
  }

  const pilot = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    pilot[i] = 0.7 * Math.sin(2 * Math.PI * frequency * nominalPosition[i] / rate);
  }

  // voiceBase[u] = nominal[T(u)]；再按 L[l] = voiceBase[l - s] 放置接口时差。
  const program = new Float32Array(frames);
  for (let l = 0; l < frames; l++) {
    const u = l - programShift;
    if (u < 0 || u >= frames - 1) { program[l] = 0; continue; }
    // u 是基坐标（帧索引）；nominalPosition[u] 是该坐标积分出的标称位置，
    // 对 u 线性插值得到 T(u)，再在 nominal 中取值。
    const u0 = Math.floor(u);
    const fraction = u - u0;
    const tPosition = nominalPosition[u0] * (1 - fraction)
      + nominalPosition[Math.min(frames - 1, u0 + 1)] * fraction;
    program[l] = sampleNominal(nominal, tPosition);
  }

  return {
    rate,
    tracks: [program, pilot],
    truth: {
      programShift,
      frequency,
      changeFrame,
      markerNominalFrame,
      markerHz,
      nominalPosition,
      markerInProgramFrame: markerNominalFrame + programShift, // L 中标记中心约在此
    },
  };
}

function sampleNominal(nominal, position) {
  if (position < 0 || position >= nominal.length - 1) return 0;
  return linearSample(nominal, position);
}

// 在校速输出中定位单个冲激标记：窗口内取 |样值| 最大点并抛物线插值。
export function locateImpulse(samples, expectedFrame, halfSeconds = 0.1, rate = 16000) {
  const half = Math.round(rate * halfSeconds);
  const center = Math.round(expectedFrame);
  const from = Math.max(1, center - half);
  const to = Math.min(samples.length - 2, center + half);
  let peak = from;
  for (let i = from; i <= to; i++) {
    if (Math.abs(samples[i]) > Math.abs(samples[peak])) peak = i;
  }
  const y0 = Math.abs(samples[peak - 1]);
  const y1 = Math.abs(samples[peak]);
  const y2 = Math.abs(samples[peak + 1]);
  const denominator = y0 - 2 * y1 + y2;
  let time = peak;
  if (denominator < 0) {
    const delta = 0.5 * (y0 - y2) / denominator;
    if (Number.isFinite(delta) && Math.abs(delta) <= 1) time = peak + delta;
  }
  return { frame: time, amplitude: y1, index: peak };
}

// 在校速输出中定位标记猝发的亚帧中心（能量包络峰 + 抛物线插值）。
export function findMarker(samples, rate, expectedFrame, searchHalfSeconds = 0.25) {
  const half = Math.round(rate * searchHalfSeconds);
  const center = Math.round(expectedFrame);
  const from = Math.max(1, center - half);
  const to = Math.min(samples.length - 2, center + half);
  const smoothed = new Float64Array(samples.length);
  const width = Math.max(2, Math.round(rate * 0.002));
  for (let i = from; i <= to; i++) {
    let sum = 0;
    let count = 0;
    for (let k = Math.max(0, i - (width >> 1)); k <= Math.min(samples.length - 1, i + (width >> 1)); k++) {
      sum += Math.abs(samples[k]);
      count++;
    }
    smoothed[i] = sum / count;
  }
  let peak = from;
  for (let i = from; i <= to; i++) if (smoothed[i] > smoothed[peak]) peak = i;
  let time = peak;
  const y0 = smoothed[peak - 1] ?? 0;
  const y1 = smoothed[peak];
  const y2 = smoothed[peak + 1] ?? 0;
  const denominator = y0 - 2 * y1 + y2;
  if (denominator < 0) {
    const delta = 0.5 * (y0 - y2) / denominator;
    if (Number.isFinite(delta) && Math.abs(delta) <= 1) time = peak + delta;
  }
  return { frame: time, amplitude: y1 };
}

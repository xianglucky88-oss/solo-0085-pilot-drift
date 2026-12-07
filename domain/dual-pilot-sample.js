// 合成「同一卷录音、右轨前后两种标称导频、中段串音重叠」的双导频换频测试带。
// 所有 ground truth（真实换频点、真实带速曲线、失锁段）都在此显式定义，供演示与回归核对。

export const dualSample = {
  rate: 16000,
  seconds: 10,
  // 两种已知标称导频
  pilotA: 300, // 前段标称
  pilotB: 450, // 后段标称
  // 现场记录只能给出的「可能换频区间」（秒），真实换频点藏在其中
  switchWindow: [4.4, 6.2],
  trueSwitch: 5.0,
  // 串音（两种导频同时出现）区间（秒）
  crosstalk: [4.7, 5.3],
  // 右轨导频失锁（无可靠导频）区间（秒）：一处在换频区外，一处在换频区内
  dropouts: [
    [2.0, 2.2], // 换频区外、A 段内的短失锁 -> 桥接
    [5.4, 5.75] // 换频区内的双盲段 -> 无法区分频源 -> 标称回退
  ]
};

function inside(second, ranges) {
  return ranges.some(([from, to]) => second >= from && second < to);
}

export function exampleDualPilot() {
  const { rate, seconds, pilotA, pilotB, trueSwitch, crosstalk, dropouts } = dualSample;
  const frames = rate * seconds;
  const program = new Float32Array(frames);
  const guide = new Float32Array(frames);

  // 真实播放带速 r(t)：全程连续、无跳变；换频点 5.0s 处刻意保持平滑。
  // 基线 1.02 + 慢漂移 + 局部起伏，幅度约 ±9%，换频区之外保留可实测的真实变化。
  const speedAt = (t) =>
    1.02 +
    0.045 * Math.sin(2 * Math.PI * 0.21 * t) +
    0.025 * Math.sin(2 * Math.PI * 0.73 * t + 1.1);

  let tau = 0; // 磁带（重放）时间，按真实带速积分
  let phaseA = 0;
  let phaseB = 0;
  const truth = new Float32Array(frames);

  for (let i = 0; i < frames; i++) {
    const t = i / rate;
    const r = speedAt(t);
    truth[i] = r;
    tau += r / rate;

    const isDrop = inside(t, dropouts);
    const beforeSwitch = t < trueSwitch;
    const inCross = inside(t, [crosstalk]);

    // 主导频：换频前 A，换频后 B；串音区两者都在。
    const aOn = !isDrop && (beforeSwitch || inCross);
    const bOn = !isDrop && (!beforeSwitch || inCross);

    // 导频相位按磁带时间累积：重放频率 = 标称 * r
    phaseA += (2 * Math.PI * pilotA * r) / rate;
    phaseB += (2 * Math.PI * pilotB * r) / rate;

    // 串音副导频比主导频弱，模拟磁迹串音
    const mainLevel = 0.7;
    const crossLevel = 0.28;
    let g = 0;
    if (aOn) g += (beforeSwitch ? mainLevel : crossLevel) * Math.sin(phaseA);
    if (bOn) g += (!beforeSwitch ? mainLevel : crossLevel) * Math.sin(phaseB);
    guide[i] = g;

    // 节目轨（左声道）：两个乐音分音 + 弱噪声，供试听
    program[i] =
      0.35 * Math.sin(2 * Math.PI * 173 * tau) +
      0.16 * Math.sin(2 * Math.PI * 273 * tau) +
      0.01 * (Math.sin(2 * Math.PI * 1377 * tau) + Math.sin(2 * Math.PI * 2719 * tau));
  }

  return {
    rate,
    tracks: [program, guide],
    truth: { speed: truth, speedAt, ...dualSample }
  };
}

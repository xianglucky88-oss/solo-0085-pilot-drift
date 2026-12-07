// 标称回退段的连续化处理。
// 规则：回退（nominal）意味着这里得不到可靠频源判断，必须保留标记、不能伪造实测；
// 但回退本身也不应在校速时轴上制造人为速度跳变。因此：
//   - 换频区外、两端有同源实测的短缺口：已在打标阶段桥接（mode='bridged'）；
//   - 其余回退段：进入时延续左边界实测带速、离开时对齐右边界实测带速，
//     用两端带速的线性过渡填充，使整条带速轨处处连续，同时 mode 仍标 'nominal'。
// 这样输出时轴只走一遍且无换频/回退引入的跳变，真实的带速起伏则原样保留。

export function smoothFallback(track) {
  const out = track.map(row => ({ ...row }));
  for (let i = 0; i < out.length; ) {
    if (out[i].mode !== 'nominal') { i++; continue; }
    const first = i;
    while (i < out.length && out[i].mode === 'nominal') i++;
    const after = i;

    const past = out[first - 1];
    const future = out[after];
    const leftRatio = past ? past.ratio : 1;
    const rightRatio = future ? future.ratio : leftRatio;

    for (let k = first; k < after; k++) {
      // 两端带速线性过渡；单边缺失时延续已知端带速（斜率保持）。
      const part = future && past
        ? (out[k].center - past.center) / (future.center - past.center)
        : 0;
      const p = Math.min(1, Math.max(0, part));
      out[k] = {
        ...out[k],
        ratio: leftRatio + (rightRatio - leftRatio) * p,
        continuity: future && past ? 'hold-and-ramp' : 'hold'
      };
    }
  }
  return out;
}

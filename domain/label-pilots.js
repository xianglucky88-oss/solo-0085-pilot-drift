// 双导频频源判定与融合。
// 输入两路同网格的窄带检测 + 现场记录的「可能换频区间」，对每个分析块给出：
//   source: 'A' | 'B' | 'fused' | 'ambiguous'
//   mode:   'measured' | 'bridged' | 'nominal'（回退）
// 关键规则：
//   - 换频区间之外，只采纳该侧标称导频，串音副导频不计时；
//   - 换频区间之内，两导频都可靠时按各自锁相幅度加权融合成同一条带速（只计时一次，
//     绝不重复计时）；两个读数对应同一物理带速，加权平均还能压低串音拍频噪声；
//   - 无法从连续带速区分频源（双盲、或无两端同源实测可桥接）时标 ambiguous 并留待标称回退；
//   - 换频本身不产生速度跳变：融合权重随主导频幅度连续变化，过渡天然平滑。

export const MAX_BRIDGE_HOPS = 5; // 可桥接的连续失锁块数（块步长 40ms，即最多 200ms）

function clamp01(v) {
  return Math.min(1, Math.max(0, v));
}

export function labelPilots(detA, detB, switchWindow) {
  if (detA.rows.length !== detB.rows.length) {
    throw new Error('两路导频检测的分析块网格不一致，无法逐块判定。');
  }
  const [winFrom, winTo] = switchWindow;
  if (!(Number.isFinite(winFrom) && Number.isFinite(winTo)) || winFrom >= winTo) {
    throw new Error('换频区间须为有限的 [起, 止) 且起 < 止。');
  }

  const rows = detA.rows.map((a, i) => {
    const b = detB.rows[i];
    const t = a.centerSeconds;
    const inWindow = t >= winFrom && t < winTo;
    const base = {
      index: i,
      start: a.start,
      end: a.end,
      center: a.center,
      centerSeconds: t,
      ampA: a.amplitude,
      ampB: b.amplitude,
      ratioA: a.ratio,
      ratioB: b.ratio,
      reliableA: a.reliable,
      reliableB: b.reliable,
      inSwitchWindow: inWindow,
      source: 'ambiguous',
      confidence: 'none',
      ratio: 1,
      mode: 'nominal'
    };

    const aGood = a.reliable && a.ratio !== null;
    const bGood = b.reliable && b.ratio !== null;

    if (inWindow) {
      if (aGood && bGood) {
        // 两导频同时可靠：按锁相幅度加权融合，权重随主导频连续变化 -> 换频无跳变。
        const w = a.amplitude + b.amplitude > 0 ? a.amplitude / (a.amplitude + b.amplitude) : 0.5;
        return {
          ...base,
          source: 'fused',
          confidence: 'dual',
          mode: 'measured',
          ratio: clamp01(w) * a.ratio + (1 - clamp01(w)) * b.ratio,
          weightA: clamp01(w)
        };
      }
      if (aGood) return { ...base, source: 'A', confidence: 'single', mode: 'measured', ratio: a.ratio };
      if (bGood) return { ...base, source: 'B', confidence: 'single', mode: 'measured', ratio: b.ratio };
      // 双盲：换频区内无法判断此刻该听哪个频 -> 留待回退。
      return { ...base, source: 'ambiguous', confidence: 'blind' };
    }

    // 换频区间之外：只采纳该侧标称导频，另一侧即便有串音也不计时。
    if (t < winFrom) {
      if (aGood) return { ...base, source: 'A', confidence: 'single', mode: 'measured', ratio: a.ratio };
      return { ...base, source: 'ambiguous', confidence: 'blind' };
    }
    if (bGood) return { ...base, source: 'B', confidence: 'single', mode: 'measured', ratio: b.ratio };
    return { ...base, source: 'ambiguous', confidence: 'blind' };
  });

  return bridgeGaps(rows);
}

// 短失锁桥接：仅当缺口两端都是实测块、属于同一频源、且缺口不超过上限时才插值；
// 换频区内的双盲区、以及任何无两端同源实测支撑的缺口一律保留标称回退。
function bridgeGaps(rows) {
  const out = rows.map(row => ({ ...row }));
  for (let i = 0; i < out.length; ) {
    if (out[i].mode === 'measured') { i++; continue; }
    const first = i;
    while (i < out.length && out[i].mode !== 'measured') i++;
    const after = i;
    const past = out[first - 1];
    const future = out[after];
    const span = after - first;
    const sameSource =
      past && future &&
      (past.source === 'A' || past.source === 'B') &&
      past.source === future.source;
    const bracketed = !!past && !!future && span > 0 && span <= MAX_BRIDGE_HOPS;
    if (bracketed && sameSource) {
      for (let k = first; k < after; k++) {
        const part = (out[k].center - past.center) / (future.center - past.center);
        out[k] = {
          ...out[k],
          source: past.source,
          confidence: 'bridged',
          mode: 'bridged',
          ratio: past.ratio + (future.ratio - past.ratio) * part
        };
      }
    }
  }
  return out;
}

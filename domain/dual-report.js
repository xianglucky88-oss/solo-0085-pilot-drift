// 双导频校速报告：把逐块判定汇总成可查询的分段清单与失判位置，
// 让导出后能查到「哪段按哪个标称频率解释」以及「哪些位置得不到可靠判断」。

export function describeDualCalibration(result) {
  const { rate, labeled, track, pilotA, pilotB, switchWindow, anchors, samples } = result;
  const withRate = labeled.map(row => ({ ...row, rateScale: rate }));

  // 按 (source, mode) 合并连续块，得到按频源解释的时间分段。
  const segments = [];
  let cur = null;
  for (const row of withRate) {
    const key = `${row.source}|${row.mode}`;
    if (!cur || cur.key !== key) {
      cur = {
        key,
        source: row.source,
        mode: row.mode,
        confidence: row.confidence,
        nominalHz: row.source === 'A' ? pilotA : row.source === 'B' ? pilotB : null,
        startSeconds: row.start / rate,
        endSeconds: row.end / rate,
        startSample: row.start,
        endSample: row.end,
        blocks: 0,
        ratioMin: Infinity,
        ratioMax: -Infinity
      };
      segments.push(cur);
    }
    cur.endSeconds = row.end / rate;
    cur.endSample = row.end;
    cur.blocks += 1;
    cur.ratioMin = Math.min(cur.ratioMin, row.ratio);
    cur.ratioMax = Math.max(cur.ratioMax, row.ratio);
  }
  for (const seg of segments) {
    if (!Number.isFinite(seg.ratioMin)) { seg.ratioMin = null; seg.ratioMax = null; }
  }

  // 得不到可靠判断的位置：所有标称回退块（ambiguous），按连续区间列出并注明原因。
  const unresolved = [];
  let gap = null;
  for (const row of withRate) {
    if (row.mode !== 'nominal') { gap = null; continue; }
    if (!gap) {
      gap = {
        reason: row.confidence === 'conflict' ? '两导频带速读数相互矛盾，无法区分频源'
          : row.inSwitchWindow ? '换频区内双导频均失锁，无法判定频源'
          : '该侧标称导频失锁且无两端实测可桥接',
        startSeconds: row.start / rate,
        endSeconds: row.end / rate,
        startSample: row.start,
        endSample: row.end,
        blocks: 0
      };
      unresolved.push(gap);
    }
    gap.endSeconds = row.end / rate;
    gap.endSample = row.end;
    gap.blocks += 1;
  }

  const count = mode => labeled.filter(row => row.mode === mode).length;
  const measured = labeled.filter(row => row.mode === 'measured');
  const switchBlocks = labeled.filter(row => row.inSwitchWindow);

  return {
    rate,
    pilotA,
    pilotB,
    switchWindowSeconds: switchWindow,
    inputFrames: anchors.at(-1).input + 1,
    outputFrames: samples.length,
    blockHopSeconds: result.detA.hop / rate,
    counts: {
      measured: count('measured'),
      bridged: count('bridged'),
      nominal: count('nominal'),
      total: labeled.length
    },
    bySource: {
      pilotA_Hz: pilotA,
      pilotB_Hz: pilotB,
      blocksA: labeled.filter(r => r.source === 'A').length,
      blocksB: labeled.filter(r => r.source === 'B').length,
      blocksFused: labeled.filter(r => r.source === 'fused').length,
      blocksAmbiguous: labeled.filter(r => r.source === 'ambiguous').length
    },
    measuredSpeedRange: measured.length
      ? [Math.min(...measured.map(r => r.ratio)), Math.max(...measured.map(r => r.ratio))]
      : null,
    switchRegion: {
      windowSeconds: switchWindow,
      fusedBlocks: switchBlocks.filter(r => r.source === 'fused').length,
      ambiguousBlocks: switchBlocks.filter(r => r.source === 'ambiguous').length,
      measuredBlocks: switchBlocks.filter(r => r.mode === 'measured' || r.mode === 'bridged').length
    },
    segments,
    unresolvedRegions: unresolved,
    // 逐块明细：labelRatio 是判定依据，ratioApplied 是真正用于时轴积分的连续化带速。
    perBlock: labeled.map((row, idx) => ({
      tSeconds: row.centerSeconds,
      source: row.source,
      mode: row.mode,
      confidence: row.confidence,
      nominalHz: row.source === 'A' ? pilotA : row.source === 'B' ? pilotB : null,
      labelRatio: row.ratio,
      ratioApplied: track[idx].ratio,
      continuity: track[idx].continuity ?? 'direct',
      amplitudeA: row.ampA,
      amplitudeB: row.ampB,
      ratioA: row.ratioA,
      ratioB: row.ratioB,
      inSwitchWindow: row.inSwitchWindow
    }))
  };
}

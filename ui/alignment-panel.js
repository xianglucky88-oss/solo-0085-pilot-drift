import { alignmentSummary } from '../domain/aligned-calibration.js';

const STATUS_TEXT = {
  aligned: '已对准',
  ambiguous: '两个时差同样说得通',
  unresolved: '无法可靠对准',
};

// 把校准片对准结果渲染到状态段；element.dataset.status 驱动配色。
export function renderAlignment(element, alignment, rate = 16000) {
  if (!element) return;
  if (!alignment) {
    element.dataset.status = 'idle';
    element.textContent = '尚未载入校准片：按左右帧同相处理。载入把同一串非等间隔脉冲送入两路的校准片后，将自动找出领先通道与亚帧时差。';
    return;
  }
  const summary = alignmentSummary(alignment, rate);
  element.dataset.status = summary.status;
  const head = `校准片：${STATUS_TEXT[summary.status] ?? summary.status}。`;
  if (summary.status === 'aligned') {
    element.textContent = [
      head,
      `领先一路：${summary.leaderText}；时差（导频−节目）${summary.pilotDelayFrames.toFixed(3)} 帧，约 ${summary.leadMilliseconds.toFixed(3)} ms，精度离散 ${(summary.precisionFrames ?? 0).toFixed(3)} 帧；凭 ${summary.matchedPulses} 个真正对应的非等间隔脉冲对准（节目 ${summary.pulseCounts.program} / 导频 ${summary.pulseCounts.pilot} 个事件）。`,
    ].join(' ');
  } else if (summary.status === 'ambiguous') {
    const candidates = (alignment.candidates ?? [])
      .map(candidate => `${candidate.pilotDelay.toFixed(2)} 帧（${candidate.count} 个脉冲）`)
      .join('；');
    element.textContent = `${head} ${summary.warning ?? ''} 候选：${candidates}。本次校速保留未加偏移的现有结果。`;
  } else {
    element.textContent = `${head} ${summary.reason ?? '脉冲证据不足。'} 本次按无时差的现有校速结果处理，请检查校准片后重做标定。`;
  }
}

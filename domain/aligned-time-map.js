// 带接口固定时差的校速时基。
//
// 常规校速把导频窗口中心（导频坐标 r）直接当作节目帧坐标。换接口后校准片
// 测得 programShift s = E_program - E_pilot：导频证据 r 对应的节目位置是
// l = r + s。本模块把导频速度剖面整体平移到节目坐标，并按共同覆盖区补齐
// 两端：
//   - 共同覆盖区 = 导频坐标 [0, frames-1] 经 l=r+s 后与节目 [0,frames-1] 的交；
//   - 覆盖区之外的节目边段没有对应导频样本，速度比恒为 1（标称速）；
//   - 覆盖区内的速度剖面与原导频时基逐段一致，跨过覆盖边线但在原导频里
//     完整记录的周期仍已包含在 track 中，不需要丢弃。
//
// 输出是显式分段映射 segments：每段带节目坐标端点、端点速度比和累计输出
// 时钟，逆映射仍使用 invert-map 的二次求根公式。shift=0 且无边段时，分段与
// timeMap 的锚点链一一对应、积分浮点结果相同。

import { commonCoverage } from './channel-alignment.js';

export function pilotKnots(track, frames) {
  const knots = [{ r: 0, ratio: track[0].ratio }];
  for (const row of track) {
    if (row.center > 0 && row.center < frames - 1) knots.push({ r: row.center, ratio: row.ratio });
  }
  knots.push({ r: frames - 1, ratio: track.at(-1).ratio });
  return knots;
}

export function ratioAtKnots(knots, position) {
  if (position <= knots[0].r) return knots[0].ratio;
  const last = knots.at(-1);
  if (position >= last.r) return last.ratio;
  for (let i = 1; i < knots.length; i++) {
    if (position <= knots[i].r) {
      const left = knots[i - 1];
      const right = knots[i];
      const part = (position - left.r) / (right.r - left.r);
      return left.ratio + (right.ratio - left.ratio) * part;
    }
  }
  return last.ratio;
}

export function alignedTimeMap(track, frames, programShift) {
  const shift = Number(programShift) || 0;
  if (!Number.isFinite(shift) || Math.abs(shift) >= frames) {
    throw new Error('校准时差超出素材长度，无法建立对齐时基。');
  }
  const knots = pilotKnots(track, frames);
  const coverage = commonCoverage(frames, shift);
  const segments = [];
  let output = 0;

  const pushSegment = (l0, l1, ratio0, ratio1) => {
    if (!(l1 > l0)) return;
    const out0 = output;
    const delta = (l1 - l0) * (ratio0 + ratio1) / 2;
    output += delta;
    segments.push({ l0, l1, ratio0, ratio1, out0, out1: output });
  };

  // 节目起始边段：无导频对应，标称速。
  if (coverage.programStart > 0) {
    pushSegment(0, coverage.programStart, 1, 1);
  }

  // 共同覆盖区：在导频坐标内按锚点/边界切分，再平移到节目坐标。
  const rLo = coverage.pilotStart;
  const rHi = coverage.pilotEnd;
  const breaks = [rLo];
  for (const knot of knots) {
    if (knot.r > rLo + 1e-12 && knot.r < rHi - 1e-12) breaks.push(knot.r);
  }
  breaks.push(rHi);
  for (let i = 1; i < breaks.length; i++) {
    const ra = breaks[i - 1];
    const rb = breaks[i];
    pushSegment(ra + shift, rb + shift, ratioAtKnots(knots, ra), ratioAtKnots(knots, rb));
  }

  // 节目结尾边段：标称速。
  if (coverage.programEnd < frames - 1) {
    pushSegment(coverage.programEnd, frames - 1, 1, 1);
  }

  return { segments, totalOutput: output, coverage, programShift: shift };
}

// 节目坐标 -> 输出时钟（正映射，用于把用户选的节目区间换算成输出帧范围）。
export function programToOutput(segments, programPosition) {
  for (const segment of segments) {
    if (programPosition <= segment.l1 || segment === segments.at(-1)) {
      const width = segment.l1 - segment.l0;
      const part = width === 0 ? 0 : Math.min(1, Math.max(0, (programPosition - segment.l0) / width));
      const ratio = segment.ratio0 + (segment.ratio1 - segment.ratio0) * part;
      return segment.out0 + (programPosition - segment.l0) * (segment.ratio0 + ratio) / 2;
    }
  }
  return segments.at(-1).out1;
}

export function outputFrameRange(segments, programStart, programEnd, fullFrameCount) {
  const first = programToOutput(segments, programStart);
  const last = programToOutput(segments, programEnd);
  const start = Math.max(0, Math.min(fullFrameCount - 1, Math.floor(first)));
  const end = Math.max(start + 1, Math.min(fullFrameCount, Math.ceil(last)));
  return { start, end };
}

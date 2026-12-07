#!/usr/bin/env node
// 双导频换频校速 CLI。
//
// 用法：
//   node tools/calibrate-dual.js --demo --out-dir <目录>
//       用内置合成换频带（ground truth 已知）跑全流程并落盘。
//   node tools/calibrate-dual.js --in <双轨.wav> --pilot-a 300 --pilot-b 450 \
//       --switch-from 4.4 --switch-to 6.2 --out-dir <目录> [--name tape]
//
// 产出（写入 <out-dir>）：
//   <name>.calibrated.wav  校速后单声道、全程可试听
//   <name>.report.json     分段频源/失判区间/逐块明细
//   <name>.track.csv       逐块带速与标签（便于外部核查）

import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { calibrateDual } from '../domain/calibration-dual.js';
import { describeDualCalibration } from '../domain/dual-report.js';
import { exampleDualPilot } from '../domain/dual-pilot-sample.js';
import { writeWave } from '../domain/wave-write.js';
import { readWave } from '../domain/wave-read.js';

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) { args[key] = true; }
      else { args[key] = next; i++; }
    }
  }
  return args;
}

function csvEscape(value) {
  const s = value === null || value === undefined ? '' : String(value);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function trackToCsv(report) {
  const header = ['t_seconds', 'source', 'mode', 'confidence', 'nominal_hz',
    'label_ratio', 'ratio_applied', 'continuity',
    'amplitude_a', 'amplitude_b', 'ratio_a', 'ratio_b', 'in_switch_window'];
  const lines = [header.join(',')];
  for (const row of report.perBlock) {
    lines.push([
      row.tSeconds.toFixed(4), row.source, row.mode, row.confidence,
      row.nominalHz ?? '',
      row.labelRatio.toFixed(6), row.ratioApplied.toFixed(6), row.continuity,
      row.amplitudeA.toFixed(5), row.amplitudeB.toFixed(5),
      row.ratioA === null ? '' : row.ratioA.toFixed(6),
      row.ratioB === null ? '' : row.ratioB.toFixed(6),
      row.inSwitchWindow ? 1 : 0
    ].map(csvEscape).join(','));
  }
  return lines.join('\n') + '\n';
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const outDir = resolve(args['out-dir'] || '.');
  mkdirSync(outDir, { recursive: true });
  const name = args.name || 'dual';

  let input;
  let pilotA;
  let pilotB;
  let switchWindow;

  if (args.demo) {
    const demo = exampleDualPilot();
    input = { rate: demo.rate, tracks: demo.tracks };
    pilotA = demo.truth.pilotA;
    pilotB = demo.truth.pilotB;
    switchWindow = demo.truth.switchWindow;
  } else {
    if (!args.in) throw new Error('需要 --in <双轨.wav>，或使用 --demo。');
    if (args['pilot-a'] === undefined || args['pilot-b'] === undefined
      || args['switch-from'] === undefined || args['switch-to'] === undefined) {
      throw new Error('真实 WAV 须提供 --pilot-a、--pilot-b、--switch-from、--switch-to。');
    }
    const buffer = readFileSync(resolve(args.in)).buffer.slice(0);
    input = readWave(buffer);
    pilotA = Number(args['pilot-a']);
    pilotB = Number(args['pilot-b']);
    switchWindow = [Number(args['switch-from']), Number(args['switch-to'])];
  }

  const result = calibrateDual(input, pilotA, pilotB, switchWindow);
  const report = describeDualCalibration(result);

  const wavPath = resolve(outDir, `${name}.calibrated.wav`);
  const jsonPath = resolve(outDir, `${name}.report.json`);
  const csvPath = resolve(outDir, `${name}.track.csv`);

  writeFileSync(wavPath, Buffer.from(writeWave(result.rate, [result.samples])));
  writeFileSync(jsonPath, JSON.stringify(report, null, 2));
  writeFileSync(csvPath, trackToCsv(report));

  const summary = {
    wav: wavPath,
    report: jsonPath,
    csv: csvPath,
    rate: report.rate,
    pilotA_Hz: report.pilotA,
    pilotB_Hz: report.pilotB,
    switchWindowSeconds: report.switchWindowSeconds,
    inputFrames: report.inputFrames,
    outputFrames: report.outputFrames,
    counts: report.counts,
    bySource: report.bySource,
    measuredSpeedRange: report.measuredSpeedRange,
    unresolvedRegions: report.unresolvedRegions.map(r =>
      `${r.startSeconds.toFixed(2)}-${r.endSeconds.toFixed(2)}s（${r.reason}）`)
  };
  console.log(JSON.stringify(summary, null, 2));
}

main();

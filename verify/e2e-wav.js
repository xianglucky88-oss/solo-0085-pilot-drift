// 端到端：把合成双导频带写成真实 WAV 文件，再用 CLI 同款领域管线从文件读入处理。
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { exampleDualPilot } from '../domain/dual-pilot-sample.js';
import { writeWave } from '../domain/wave-write.js';
import { readWave } from '../domain/wave-read.js';
import { calibrateDual } from '../domain/calibration-dual.js';
import { describeDualCalibration } from '../domain/dual-report.js';

const demo = exampleDualPilot();
mkdirSync('output/e2e', { recursive: true });
const path = 'output/e2e/raw-dual.wav';
writeFileSync(path, Buffer.from(writeWave(demo.rate, demo.tracks)));

// 模拟 CLI：读文件 -> 用现场记录参数校准
const loaded = readWave(readFileSync(path).buffer.slice(0));
const result = calibrateDual(
  loaded,
  demo.truth.pilotA,
  demo.truth.pilotB,
  demo.truth.switchWindow
);
const report = describeDualCalibration(result);
console.log(JSON.stringify({
  sourceWav: path,
  inputFrames: report.inputFrames,
  outputFrames: report.outputFrames,
  counts: report.counts,
  unresolved: report.unresolvedRegions.length,
  segmentKinds: [...new Set(report.segments.map(s => `${s.source}:${s.mode}`))]
}, null, 2));

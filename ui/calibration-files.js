import { byId } from './dom.js';
import { download } from './download.js';
import { writeWave } from '../domain/wave-write.js';
import { describeCalibration } from '../domain/calibration-report.js';

export function attachCalibrationFiles(result) {
  byId('save').onclick = () => {
    const value = result();
    download('pilot-corrected.wav', writeWave(value.rate, [value.samples]), 'audio/wav');
  };
  byId('report').onclick = () => {
    const value = result();
    const alignment = value.alignment
      ? {
          status: value.alignment.status,
          leader: value.alignment.leader,
          pilotDelayFrames: value.alignment.pilotDelay,
          programShiftFrames: value.alignment.programShift,
          precisionFrames: value.alignment.precision,
          matchedPulses: value.alignment.matches?.length ?? 0,
          candidates: value.alignment.candidates ?? [],
          warning: value.alignment.warning ?? null,
        }
      : null;
    download('pilot-evidence.json', JSON.stringify({
      summary: describeCalibration(value),
      calibration: alignment,
      appliedShiftFrames: value.appliedShift ?? 0,
      coverage: value.coverage ?? null,
      warning: value.warning ?? null,
      track: value.track,
      anchors: value.anchors,
      segments: value.segments ?? null,
    }, null, 2), 'application/json');
  };
}

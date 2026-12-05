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
    download('pilot-evidence.json', JSON.stringify({ summary: describeCalibration(value), track: value.track, anchors: value.anchors, marks: value.marks }, null, 2), 'application/json');
  };
}

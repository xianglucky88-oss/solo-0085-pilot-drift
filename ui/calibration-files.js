import { byId } from './dom.js';
import { download } from './download.js';
import { stereoDelivery, monoDelivery } from '../domain/delivery.js';
import { describeCalibration } from '../domain/calibration-report.js';

export function attachCalibrationFiles(result) {
  byId('save').onclick = () => {
    const value = result();
    // 单轨导出与双轨交付共用 result.samples 同一份节目样本。
    download('pilot-corrected-mono.wav', monoDelivery(value), 'audio/wav');
  };
  byId('save-stereo').onclick = () => {
    const value = result();
    download('pilot-corrected-stereo.wav', stereoDelivery(value), 'audio/wav');
  };
  byId('report').onclick = () => {
    const value = result();
    const audit = value.audit ?? null;
    download('pilot-evidence.json', JSON.stringify({
      summary: describeCalibration(value),
      track: value.track,
      anchors: value.anchors,
      frequencyAudit: audit && { summary: audit.summary, rows: audit.rows },
    }, null, 2), 'application/json');
  };
}

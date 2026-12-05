// 通道对准的常用入口别名，实现见 channel-alignment.js / aligned-calibration.js。
export { pulseEvents } from './pulse-events.js';
export {
  alignPulseTracks,
  alignCalibration,
  commonCoverage,
  alignmentDefaults,
} from './channel-alignment.js';
export { calibrateWithCalibration, alignmentSummary } from './aligned-calibration.js';
export { alignedTimeMap, programToOutput, outputFrameRange } from './aligned-time-map.js';
export { renderCalibrationRange, renderSegmentRange, renderAnchorRange } from './segment-render.js';

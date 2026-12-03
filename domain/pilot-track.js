import { validatePilot } from './pilot-settings.js';
import { crossings } from './crossings.js';
import { periods } from './periods.js';
import { windows } from './window-observations.js';

export function observePilot(pilot, rate, frequency) {
  validatePilot(rate, frequency);
  return windows(periods(crossings(pilot), rate / frequency), pilot.length, rate, frequency);
}

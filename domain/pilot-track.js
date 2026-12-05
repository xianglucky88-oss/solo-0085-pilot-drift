import { validatePilot } from './pilot-settings.js';
import { despike } from './despike.js';
import { crossings } from './crossings.js';
import { vetEdges } from './phase-evidence.js';
import { periods } from './periods.js';
import { windows } from './window-observations.js';

export function observePilot(pilot, rate, frequency) {
  validatePilot(rate, frequency);
  const expected = rate / frequency;
  const rawEdges = crossings(pilot);
  const clean = despike(pilot, expected);
  const cleanEdges = crossings(clean);
  const spikes = rawEdges.filter(edge => !cleanEdges.some(other => Math.abs(other - edge) <= 1.5)).length;
  const { accepted, rejected } = vetEdges(clean, cleanEdges, expected);
  const { observations, uncertain } = periods(accepted.map(edge => edge.edge), expected);
  const rows = windows(observations, pilot.length, rate, frequency, uncertain);
  return { rows, uncertain, spikes, rejected: rejected.length };
}

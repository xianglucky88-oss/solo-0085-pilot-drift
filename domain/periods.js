// Cycle counting between consecutive vetted pilot edges.
//
// Consecutive rising crossings of the pilot are an integer number of cycles
// apart. A span is only credible evidence when exactly one integer count fits
// the local playback speed recovered from neighbouring one-cycle spans. When
// zero or several counts fit (for example inside a dropout, or a complete but
// truncated pilot fragment too short to anchor the count), the number of missed
// cycles is unknown: that span is reported as an uncertainty interval instead of
// a measured speed. Marking the interval lets the existing loss-of-lock rules
// treat it as a gap rather than as a measured acceleration.

// A span lasting n nominal periods is a credible measurement of the local
// speed only when n is the nearest integer to the local reference cycle
// length, and that neighbourhood contains just that one integer. If the span
// is so short that two integers are about equally plausible, the number of
// cycles it covers is unknown.
const tolerance = .06;
const oneCycleLow = .7;
const oneCycleHigh = 1.4;

function merge(ranges) {
  const merged = [];
  for (const range of ranges) {
    const last = merged.at(-1);
    if (last && range.start <= last.end) last.end = Math.max(last.end, range.end);
    else merged.push({ ...range });
  }
  return merged;
}

function recentSpans(edges, expected) {
  const spans = [];
  for (let i = 1; i < edges.length; i++) {
    const duration = edges[i] - edges[i - 1];
    if (duration > 0) spans.push({ start: edges[i - 1], end: edges[i], duration });
  }
  return spans;
}

// One-cycle spans need no counting, so they establish the local speed that
// longer spans are judged against.
function anchors(spans, expected) {
  return spans.filter(span => span.duration / expected >= oneCycleLow && span.duration / expected <= oneCycleHigh);
}

function localSpeed(anchors, at, expected) {
  let before = null, after = null;
  for (const anchor of anchors) {
    if (anchor.end <= at) before = expected / anchor.duration;
    else if (anchor.start >= at && after === null) after = expected / anchor.duration;
  }
  if (before === null && after === null) return 1;
  if (before === null) return after;
  if (after === null) return before;
  return (before + after) / 2;
}

export function periods(edges, expected) {
  const spans = recentSpans(edges, expected);
  const fixed = anchors(spans, expected);
  const observations = [];
  const uncertain = [];
  for (const span of spans) {
    const nominal = span.duration / expected;
    if (nominal >= oneCycleLow && nominal <= oneCycleHigh) {
      observations.push({ mid: (span.start + span.end) / 2, speed: expected / span.duration, cycles: 1 });
      continue;
    }
    const reference = localSpeed(fixed, (span.start + span.end) / 2, expected);
    const nearest = Math.round(nominal * reference);
    const low = Math.ceil(nominal * reference * (1 - tolerance) - 1e-9);
    const high = Math.floor(nominal * reference * (1 + tolerance) + 1e-9);
    if (nearest > 0 && low === nearest && high === nearest) {
      observations.push({ mid: (span.start + span.end) / 2, speed: nearest * expected / span.duration, cycles: nearest });
    } else {
      uncertain.push({ start: span.start, end: span.end, reason: 'unresolved-cycles' });
    }
  }
  return { observations, uncertain: merge(uncertain) };
}

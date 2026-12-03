export function inputPosition(left, right, output) {
  const width = right.input - left.input;
  const slope = (right.ratio - left.ratio) / width;
  const delta = output - left.output;
  const root = Math.sqrt(left.ratio ** 2 + 2 * slope * delta);
  return left.input + 2 * delta / (left.ratio + root);
}

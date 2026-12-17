// Scoring. One dishonest judge out of three cannot push a criterion above the
// higher of the two honest scores, because the median is used, not the mean.

export const MAX_SCORE = 7;
const OUTLIER_GAP = 2;

export function median(values) {
  if (!values.length) throw new Error('no scores');
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** Indexes of scores at least 2 points away from every other score. */
export const outliers = (values) =>
  values.flatMap((value, i) =>
    values.length > 2 && values.every((other, j) => i === j || Math.abs(value - other) >= OUTLIER_GAP)
      ? [i] : []);

export function assertScores(values, criteria) {
  if (!Array.isArray(values) || values.length !== criteria.length
    || values.some((v) => !Number.isInteger(v) || v < 0 || v > MAX_SCORE)) {
    throw new Error(`each criterion needs a whole score from 0 to ${MAX_SCORE}`);
  }
}

/** Weighted total out of 100, rounded to two decimals. */
export function total(values, criteria) {
  const weight = criteria.reduce((sum, c) => sum + c.weight, 0);
  const points = criteria.reduce((sum, c, i) => sum + values[i] * c.weight, 0);
  return Math.round((points * 10000) / (weight * MAX_SCORE)) / 100;
}

/** Equal totals share a place: 1, 2, 2, 4. */
export function rank(items) {
  const sorted = [...items].sort((a, b) => b.total - a.total || (a.entry < b.entry ? -1 : 1));
  return sorted.map((item) => ({
    ...item,
    place: 1 + sorted.filter((other) => other.total > item.total).length,
  }));
}

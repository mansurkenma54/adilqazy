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

/** A rule book that could not lead to a fair contest is refused before anything else. */
export function assertRules(rules, judges) {
  const whole = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
  const need = (condition, message) => { if (!condition) throw new Error(`the rules are not valid: ${message}`); };
  need(whole(rules.perEntry, 1, judges.length) && whole(rules.jurySize, rules.perEntry, judges.length), 'jury size');
  need(whole(rules.minBallots, 1, rules.perEntry) && rules.minBallots * 2 > rules.perEntry, 'a work needs scores from most of its judges');
  need(whole(rules.drawDelay, 1, 1000), 'the draw block must come after closing');
  need(whole(rules.judgingHours, 1, 8760), 'time for judging');
  // Earlier published contests did not commit to these two fields.
  if ('appealSeconds' in rules || 'closesAt' in rules) {
    need(rules.closesAt === null || whole(rules.closesAt, 1, Number.MAX_SAFE_INTEGER), 'submission deadline');
    need(whole(rules.appealSeconds, rules.practice === true ? 60 : 86400, 7 * 86400), 'appeal window');
  }
  if ('appealRecords' in rules) need(rules.appealRecords === true && Boolean(rules.appealSeconds), 'appeal records need a sealed appeal window');
  need(rules.criteria.length && rules.criteria.every((c) => whole(c.weight, 1, 1000)), 'criteria');
  need(new Set(judges.map((j) => j.id)).size === judges.length
    && new Set(judges.map((j) => j.publicKey)).size === judges.length, 'every judge needs their own id and key');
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

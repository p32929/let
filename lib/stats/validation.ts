/**
 * Out-of-sample validation.
 *
 * This module is the reason the engine is allowed to claim anything. Every
 * number the user sees as "accuracy" comes from predictions made on days the
 * model never saw, using only information available before that day, and is
 * reported as a *skill score* against a naive baseline. A skill score of 0
 * means "no better than guessing the average"; negative means actively worse.
 * Those outcomes are reported rather than hidden.
 *
 * Validation is rolling-origin (expanding window), never k-fold: shuffling
 * time series data leaks the future into the training set and inflates
 * accuracy enormously.
 */

export interface RegressionMetrics {
  kind: 'regression';
  n: number;
  mae: number;
  rmse: number;
  /** Mean absolute error of the baseline (training mean). */
  baselineMae: number;
  baselineRmse: number;
  /** 1 - MSE_model/MSE_baseline. Out-of-sample R². Can be negative. */
  skill: number;
  /** Correlation between predicted and actual, out of sample. */
  correlation: number;
}

export interface ClassificationMetrics {
  kind: 'classification';
  n: number;
  /** Mean squared error of the probability forecast. */
  brier: number;
  baselineBrier: number;
  /** 1 - Brier/BaselineBrier. */
  skill: number;
  /** Area under the ROC curve, computed exactly with tie handling. */
  auc: number;
  accuracy: number;
  baselineAccuracy: number;
  logLoss: number;
  positives: number;
}

export type Metrics = RegressionMetrics | ClassificationMetrics;

export function regressionMetrics(
  actual: number[],
  predicted: number[],
  baseline: number[]
): RegressionMetrics | null {
  const n = actual.length;
  if (n === 0 || predicted.length !== n || baseline.length !== n) return null;

  let absErr = 0,
    sqErr = 0,
    baseAbs = 0,
    baseSq = 0;
  for (let i = 0; i < n; i++) {
    const e = actual[i] - predicted[i];
    const b = actual[i] - baseline[i];
    absErr += Math.abs(e);
    sqErr += e * e;
    baseAbs += Math.abs(b);
    baseSq += b * b;
  }

  // Pearson correlation of actual vs predicted.
  const ma = actual.reduce((a, b) => a + b, 0) / n;
  const mp = predicted.reduce((a, b) => a + b, 0) / n;
  let sap = 0,
    saa = 0,
    spp = 0;
  for (let i = 0; i < n; i++) {
    const da = actual[i] - ma;
    const dp = predicted[i] - mp;
    sap += da * dp;
    saa += da * da;
    spp += dp * dp;
  }
  const correlation = saa > 1e-12 && spp > 1e-12 ? sap / Math.sqrt(saa * spp) : 0;

  return {
    kind: 'regression',
    n,
    mae: absErr / n,
    rmse: Math.sqrt(sqErr / n),
    baselineMae: baseAbs / n,
    baselineRmse: Math.sqrt(baseSq / n),
    skill: baseSq > 1e-12 ? 1 - sqErr / baseSq : 0,
    correlation,
  };
}

/**
 * Area under the ROC curve via the Mann-Whitney U statistic, with ties
 * credited 0.5 (the standard convention). Returns 0.5 when one class is absent.
 */
export function rocAuc(labels: number[], scores: number[]): number {
  const pos: number[] = [];
  const neg: number[] = [];
  for (let i = 0; i < labels.length; i++) {
    (labels[i] > 0.5 ? pos : neg).push(scores[i]);
  }
  if (pos.length === 0 || neg.length === 0) return 0.5;

  let wins = 0;
  for (const p of pos) {
    for (const nv of neg) {
      if (p > nv) wins += 1;
      else if (p === nv) wins += 0.5;
    }
  }
  return wins / (pos.length * neg.length);
}

export function classificationMetrics(
  actual: number[],
  predicted: number[],
  baseline: number[]
): ClassificationMetrics | null {
  const n = actual.length;
  if (n === 0 || predicted.length !== n || baseline.length !== n) return null;

  let brier = 0,
    baseBrier = 0,
    correct = 0,
    baseCorrect = 0,
    logLoss = 0,
    positives = 0;
  for (let i = 0; i < n; i++) {
    const a = actual[i];
    const p = Math.min(1 - 1e-12, Math.max(1e-12, predicted[i]));
    brier += (p - a) ** 2;
    baseBrier += (baseline[i] - a) ** 2;
    if ((p >= 0.5 ? 1 : 0) === a) correct++;
    if ((baseline[i] >= 0.5 ? 1 : 0) === a) baseCorrect++;
    logLoss -= a * Math.log(p) + (1 - a) * Math.log(1 - p);
    positives += a;
  }

  return {
    kind: 'classification',
    n,
    brier: brier / n,
    baselineBrier: baseBrier / n,
    skill: baseBrier > 1e-12 ? 1 - brier / baseBrier : 0,
    auc: rocAuc(actual, predicted),
    accuracy: correct / n,
    baselineAccuracy: baseCorrect / n,
    logLoss: logLoss / n,
    positives,
  };
}

export interface RollingOriginResult<T> {
  /** One entry per evaluated time index. */
  points: { index: number; actual: T; predicted: T; baseline: T }[];
  skipped: number;
}

/**
 * Expanding-window backtest.
 *
 * For each index t from minTrain to n-1: fit on rows [0, t), predict row t.
 * The fit callback returns null when it cannot train (too few rows, degenerate
 * target), and those indices are counted as skipped rather than silently
 * dropped.
 */
export function rollingOrigin<T>(
  n: number,
  minTrain: number,
  fitAndPredict: (
    trainEnd: number,
    testIndex: number
  ) => { predicted: T; actual: T; baseline: T } | null
): RollingOriginResult<T> {
  const points: { index: number; actual: T; predicted: T; baseline: T }[] = [];
  let skipped = 0;
  for (let t = Math.max(1, minTrain); t < n; t++) {
    const out = fitAndPredict(t, t);
    if (!out) {
      skipped++;
      continue;
    }
    points.push({ index: t, ...out });
  }
  return { points, skipped };
}

/**
 * Pick the ridge penalty by rolling-origin validation over a log-spaced grid.
 * Chosen by held-out error, never by in-sample fit, so the penalty cannot be
 * tuned into overfitting.
 */
export const LAMBDA_GRID = [0.03, 0.1, 0.3, 1, 3, 10, 30, 100, 300];

export function selectLambda(
  grid: number[],
  score: (lambda: number) => number | null
): { lambda: number; score: number } {
  let best = grid[Math.floor(grid.length / 2)];
  let bestScore = -Infinity;
  for (const lambda of grid) {
    const s = score(lambda);
    if (s !== null && Number.isFinite(s) && s > bestScore) {
      bestScore = s;
      best = lambda;
    }
  }
  return { lambda: best, score: bestScore };
}

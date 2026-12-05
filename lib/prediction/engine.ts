/**
 * The prediction engine.
 *
 * Contract, in order of importance:
 *
 * 1. Nothing is claimed that was not measured out of sample. Accuracy comes
 * from rolling-origin backtests and is reported as skill against a naive
 * baseline, including when that skill is zero or negative.
 * 2. Feature screening happens *inside* every training window. Screening on
 * the full series and then cross-validating leaks the future into feature
 * selection and can manufacture skill from pure noise.
 * 3. Uncertainty bands come from observed backtest errors at that exact
 * horizon, not from a formula about residuals the model already saw.
 * 4. Every prediction decomposes exactly into per-feature contributions.
 */
import type { Event } from '@/types/events';
import type { Panel, EventSeries } from './dataset';
import { futureDates } from './dataset';
import {
  buildFeatureSpecs,
  buildContext,
  computeRow,
  type FeatureSpec,
  type FeatureContext,
  type FeatureGroup,
  DAY_NAMES,
} from './features';
import {
  fitRidge,
  predictRidge,
  fitLogistic,
  predictLogistic,
  explain,
  sigmoid,
  type RidgeModel,
  type LogisticModel,
} from '@/lib/stats/models';
import {
  regressionMetrics,
  classificationMetrics,
  type Metrics,
  rollingOrigin,
} from '@/lib/stats/validation';
import { mean, quantile, stdDev } from '@/lib/stats/linalg';

export type PredictionMode = 'nowcast' | 'forecast';

export interface EngineOptions {
  /** 'forecast' uses strictly historical features; 'nowcast' may read today's other entries. */
  mode: PredictionMode;
  /** Days ahead to project. */
  horizon: number;
  /** Minimum training days before the first backtest prediction. */
  minTrain: number;
  /** Candidate ridge penalties. */
  lambdaGrid: number[];
}

export const DEFAULT_OPTIONS: EngineOptions = {
  mode: 'forecast',
  horizon: 14,
  minTrain: 10,
  lambdaGrid: [0.3, 1, 3, 10, 30],
};

/**
 * Floor for modelling at all. Below this there is no second point to validate
 * against, so there is nothing to say beyond the raw average.
 *
 * Above it, the engine always produces something and grades how much it can be
 * trusted (see Verdict). Refusing to speak until day 24 is not caution, it is
 * just an empty screen on the days a new user is most curious.
 */
export const MIN_OBSERVED_DAYS = 6;

/** Held-out days needed before accuracy is quoted as a measurement. */
export const MIN_BACKTEST_POINTS = 10;

export interface Driver {
  featureKey: string;
  label: string;
  description: string;
  group: FeatureGroup;
  /** Signed contribution on the model's linear scale. */
  contribution: number;
  /** Share of the total absolute movement away from baseline. */
  share: number;
  coefficient: number;
  rawValue: number;
  displayValue: string;
  /**
   * True when the label already states the value ("it isn't a Saturday"), in
   * which case repeating it as "currently no" is redundant and reads as a
   * contradiction.
   */
  valueInLabel: boolean;
  /** Standardised value: how unusual this input is versus its own history. */
  z: number;
}

export interface PredictionPoint {
  date: string;
  dayName: string;
  /** Probability for boolean targets, expected value otherwise. */
  value: number;
  lower: number;
  upper: number;
  /** Days ahead of the last observed day. */
  horizon: number;
  /**
   * True when nothing predictive was found and this is simply the long-run
   * average. The projection is still shown, because "your usual" is a real
   * answer and a line that stops at today is not.
   */
  isBaselineOnly: boolean;
  /** What the model would say knowing nothing but the long-run average. */
  baseline: number;
  drivers: Driver[];
}

export interface BacktestPoint {
  date: string;
  actual: number;
  predicted: number;
  baseline: number;
}

export type Verdict =
  /** Validated out of sample and meaningfully better than guessing. */
  | 'useful'
  /** Validated, but only slightly better than guessing. */
  | 'weak'
  /** Validated, and no better than guessing. */
  | 'no-signal'
  /** Too few held-out days to validate. A projection is shown, unvalidated. */
  | 'early'
  /** Not enough history to model at all. */
  | 'insufficient-data';

export interface TargetAnalysis {
  event: Event;
  mode: PredictionMode;
  verdict: Verdict;
  /** Plain-language statement of what the validation showed. */
  verdictText: string;
  metrics: Metrics | null;
  /** Out-of-sample predictions, for the chart. */
  backtest: BacktestPoint[];
  /** Projection beyond the last observed day. */
  forecast: PredictionPoint[];
  /** Explanation of the next predicted day. */
  nextDay: PredictionPoint | null;
  /** Features that survived screening on the full history, ranked. */
  selectedFeatures: { key: string; label: string; group: FeatureGroup; coefficient: number }[];
  observedDays: number;
  coverage: number;
  lambda: number;
  /** Per-horizon absolute error, measured by backtest. */
  horizonError: { horizon: number; medianAbsError: number; n: number }[];
  warnings: string[];
}

// ---------------------------------------------------------------------------
// Design matrix preparation
// ---------------------------------------------------------------------------

interface Design {
  /** Indices into the candidate spec list that survived. */
  keep: number[];
  /** Column means over the training rows, used to impute gaps. */
  imputeValues: number[];
  rows: number[][];
  targets: number[];
  /** Day indices the rows correspond to. */
  dayIndices: number[];
}

/**
 * Build a training design from day indices < trainEnd.
 *
 * Features are dropped when they are too sparse or constant, gaps are imputed
 * with the training-window mean, and the survivors are ranked by absolute
 * correlation with the target. Everything here is computed from the training
 * window only , that is the whole point of the function.
 */
function prepareDesign(
  candidateMatrix: (number | null)[][],
  targetValues: (number | null)[],
  targetObserved: boolean[],
  trainEnd: number,
  maxFeatures: number
): Design | null {
  const usableDays: number[] = [];
  for (let i = 0; i < trainEnd; i++) {
    if (targetObserved[i] && targetValues[i] !== null) usableDays.push(i);
  }
  if (usableDays.length < 8) return null;

  const p = candidateMatrix[0]?.length ?? 0;
  if (p === 0) return null;

  const y = usableDays.map((i) => targetValues[i] as number);

  // Pass 1: coverage, mean and variance per candidate column.
  const columnMean: number[] = new Array(p).fill(0);
  const keepRaw: number[] = [];
  for (let j = 0; j < p; j++) {
    let sum = 0;
    let count = 0;
    for (const i of usableDays) {
      const v = candidateMatrix[i][j];
      if (v !== null) {
        sum += v;
        count++;
      }
    }
    if (count < Math.max(6, usableDays.length * 0.5)) continue;
    const m = sum / count;
    columnMean[j] = m;

    let varSum = 0;
    for (const i of usableDays) {
      const v = candidateMatrix[i][j];
      varSum += ((v === null ? m : v) - m) ** 2;
    }
    if (varSum / Math.max(1, usableDays.length - 1) < 1e-12) continue;
    keepRaw.push(j);
  }
  if (keepRaw.length === 0) return null;

  // Pass 2: rank survivors by |correlation| with the target.
  const yMean = mean(y);
  let yVar = 0;
  for (const v of y) yVar += (v - yMean) ** 2;

  const scored = keepRaw.map((j) => {
    const m = columnMean[j];
    let sxy = 0;
    let sxx = 0;
    for (let r = 0; r < usableDays.length; r++) {
      const raw = candidateMatrix[usableDays[r]][j];
      const dx = (raw === null ? m : raw) - m;
      sxy += dx * (y[r] - yMean);
      sxx += dx * dx;
    }
    const denom = Math.sqrt(sxx * yVar);
    return { j, score: denom > 1e-12 ? Math.abs(sxy / denom) : 0 };
  });

  scored.sort((a, b) => b.score - a.score);
  const keep = scored.slice(0, maxFeatures).map((s) => s.j);
  if (keep.length === 0) return null;

  const imputeValues = keep.map((j) => columnMean[j]);
  const rows = usableDays.map((i) =>
    keep.map((j, k) => {
      const v = candidateMatrix[i][j];
      return v === null ? imputeValues[k] : v;
    })
  );

  return { keep, imputeValues, rows, targets: y, dayIndices: usableDays };
}

/** Project one day's candidate row onto a prepared design. */
function projectRow(design: Design, candidateRow: (number | null)[]): number[] {
  return design.keep.map((j, k) => {
    const v = candidateRow[j];
    return v === null ? design.imputeValues[k] : v;
  });
}

/** Features per parameter budget: never fewer than 8 observations each. */
function featureBudget(nTrain: number): number {
  return Math.max(3, Math.min(14, Math.floor(nTrain / 8)));
}

// ---------------------------------------------------------------------------
// Backtesting
// ---------------------------------------------------------------------------

interface BacktestOutcome {
  points: BacktestPoint[];
  actual: number[];
  predicted: number[];
  baseline: number[];
}

/**
 * Rolling-origin backtest at a given horizon.
 *
 * For each origin t: train on [0, t), then predict day t + horizon - 1. The
 * entire design , including which features are used , is rebuilt from [0, t)
 * every single time.
 */
function backtest(
  panel: Panel,
  series: EventSeries,
  candidateMatrix: (number | null)[][],
  isBoolean: boolean,
  lambda: number,
  minTrain: number,
  horizon: number,
  stride: number
): BacktestOutcome {
  const actual: number[] = [];
  const predicted: number[] = [];
  const baseline: number[] = [];
  const points: BacktestPoint[] = [];

  const n = panel.dates.length;
  for (let t = minTrain; t + horizon - 1 < n; t += stride) {
    const testIndex = t + horizon - 1;
    if (!series.observed[testIndex] || series.values[testIndex] === null) continue;

    const design = prepareDesign(
      candidateMatrix,
      series.values,
      series.observed,
      t,
      featureBudget(t)
    );
    if (!design || design.rows.length < 8) continue;

    const row = projectRow(design, candidateMatrix[testIndex]);
    const naive = mean(design.targets);

    let yhat: number;
    if (isBoolean) {
      const model = fitLogistic(design.rows, design.targets, lambda);
      if (!model) continue;
      yhat = predictLogistic(model, row);
    } else {
      const model = fitRidge(design.rows, design.targets, lambda);
      if (!model) continue;
      yhat = predictRidge(model, row);
    }
    if (!Number.isFinite(yhat)) continue;

    const truth = series.values[testIndex] as number;
    actual.push(truth);
    predicted.push(yhat);
    baseline.push(naive);
    points.push({ date: panel.dates[testIndex], actual: truth, predicted: yhat, baseline: naive });
  }

  return { points, actual, predicted, baseline };
}

/**
 * Backtest several penalties at once.
 *
 * The design matrix , screening, imputation, column selection , depends only
 * on the training window, never on the penalty, so preparing it once per
 * origin and reusing it across the whole lambda grid avoids repeating the
 * most expensive step N times over.
 */
function backtestGrid(
  panel: Panel,
  series: EventSeries,
  candidateMatrix: (number | null)[][],
  isBoolean: boolean,
  lambdas: number[],
  minTrain: number,
  stride: number
): Map<number, BacktestOutcome> {
  const out = new Map<number, BacktestOutcome>();
  for (const l of lambdas) out.set(l, { points: [], actual: [], predicted: [], baseline: [] });

  const n = panel.dates.length;
  for (let t = minTrain; t < n; t += stride) {
    if (!series.observed[t] || series.values[t] === null) continue;

    const design = prepareDesign(
      candidateMatrix,
      series.values,
      series.observed,
      t,
      featureBudget(t)
    );
    if (!design || design.rows.length < 8) continue;

    const row = projectRow(design, candidateMatrix[t]);
    const naive = mean(design.targets);
    const truth = series.values[t] as number;

    for (const l of lambdas) {
      let yhat: number;
      if (isBoolean) {
        const model = fitLogistic(design.rows, design.targets, l);
        if (!model) continue;
        yhat = predictLogistic(model, row);
      } else {
        const model = fitRidge(design.rows, design.targets, l);
        if (!model) continue;
        yhat = predictRidge(model, row);
      }
      if (!Number.isFinite(yhat)) continue;
      const acc = out.get(l)!;
      acc.actual.push(truth);
      acc.predicted.push(yhat);
      acc.baseline.push(naive);
      acc.points.push({ date: panel.dates[t], actual: truth, predicted: yhat, baseline: naive });
    }
  }
  return out;
}

function scoreOutcome(outcome: BacktestOutcome, isBoolean: boolean): Metrics | null {
  if (outcome.actual.length < 5) return null;
  return isBoolean
    ? classificationMetrics(outcome.actual, outcome.predicted, outcome.baseline)
    : regressionMetrics(outcome.actual, outcome.predicted, outcome.baseline);
}

// ---------------------------------------------------------------------------
// Explanation
// ---------------------------------------------------------------------------

function buildDrivers(
  specs: FeatureSpec[],
  design: Design,
  model: RidgeModel | LogisticModel,
  row: number[]
): Driver[] {
  const ex = explain(model, row);
  let totalAbs = 0;
  for (const c of ex.contributions) totalAbs += Math.abs(c.value);

  const drivers: Driver[] = ex.contributions.map((c) => {
    const spec = specs[design.keep[c.index]];
    return {
      featureKey: spec.key,
      // Direction-aware wording where the feature provides it, so a yes/no
      // input sitting at "no" is never described as though it were "yes".
      label: spec.phrase ? spec.phrase(c.raw) : spec.label,
      description: spec.description,
      group: spec.group,
      contribution: c.value,
      share: totalAbs > 1e-12 ? Math.abs(c.value) / totalAbs : 0,
      coefficient: c.coefficient,
      rawValue: c.raw,
      displayValue: spec.format(c.raw),
      valueInLabel: Boolean(spec.phrase),
      z: c.z,
    };
  });

  return drivers
    .filter((d) => Math.abs(d.contribution) > 1e-9)
    .sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution));
}

// ---------------------------------------------------------------------------
// Main entry point
// ---------------------------------------------------------------------------

function verdictFor(
  metrics: Metrics | null,
  observedDays: number
): { verdict: Verdict; text: string } {
  if (observedDays < MIN_OBSERVED_DAYS) {
    return {
      verdict: 'insufficient-data',
      text: `${observedDays} day${observedDays === 1 ? '' : 's'} recorded. A prediction needs at least ${MIN_OBSERVED_DAYS} days so there is something to check it against.`,
    };
  }
  if (!metrics || metrics.n < MIN_BACKTEST_POINTS) {
    // There is a model and it produces a number, but not enough held-out days
    // to say whether that number is any good. Say exactly that.
    return {
      verdict: 'early',
      text: `Built from ${observedDays} days. That is enough to spot a pattern but not enough to prove it holds, so the projection below is a best guess rather than a measured forecast. Accuracy gets reported from about ${MIN_OBSERVED_DAYS + MIN_BACKTEST_POINTS} days.`,
    };
  }

  const skillPct = (metrics.skill * 100).toFixed(0);
  if (metrics.skill >= 0.15) {
    const detail =
      metrics.kind === 'classification'
        ? `It called ${(metrics.accuracy * 100).toFixed(0)}% of held-out days correctly (guessing your average gets ${(metrics.baselineAccuracy * 100).toFixed(0)}%), and ranks days correctly ${(metrics.auc * 100).toFixed(0)}% of the time.`
        : `Typical miss is ${metrics.mae.toFixed(2)} versus ${metrics.baselineMae.toFixed(2)} for guessing your average.`;
    return {
      verdict: 'useful',
      text: `Validated on ${metrics.n} days the model never saw: ${skillPct}% better than guessing. ${detail}`,
    };
  }
  if (metrics.skill > 0.02) {
    return {
      verdict: 'weak',
      text: `Only ${skillPct}% better than guessing your average across ${metrics.n} held-out days. Treat the projection as a rough hint, not a forecast.`,
    };
  }
  return {
    verdict: 'no-signal',
    text: `No predictable signal found. Across ${metrics.n} held-out days the model did ${metrics.skill < 0 ? 'worse' : 'no better'} than simply guessing your average, so no prediction is shown. More days of tracking, or tracking something related, may change this.`,
  };
}

/**
 * Fit, validate and explain a model for one event.
 *
 * Returns an analysis even when the answer is "this is not predictable" ,
 * that outcome is a result, not an error.
 */
export function analyzeTarget(
  panel: Panel,
  eventId: number,
  options: Partial<EngineOptions> = {}
): TargetAnalysis | null {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  const series = panel.series.find((s) => s.event.id === eventId);
  if (!series) return null;

  const warnings: string[] = [];
  const isBoolean = series.event.type === 'boolean';

  // String targets are handled by the pattern miner, not the regressor.
  if (series.event.type === 'string') return null;

  if (series.observedCount < MIN_OBSERVED_DAYS) {
    const v = verdictFor(null, series.observedCount);
    return {
      event: series.event,
      mode: opts.mode,
      verdict: v.verdict,
      verdictText: v.text,
      metrics: null,
      backtest: [],
      forecast: [],
      nextDay: null,
      selectedFeatures: [],
      observedDays: series.observedCount,
      coverage: series.coverage,
      lambda: 0,
      horizonError: [],
      warnings,
    };
  }

  // Counts and durations cannot go negative, so their intervals must not
  // either. Inferred from the record rather than declared, since the data model
  // has no notion of a lower bound.
  const neverNegative = series.values.every((v, i) => !series.observed[i] || v === null || v >= 0);
  const floorAt = (v: number) => (neverNegative ? Math.max(0, v) : v);

  const specs = buildFeatureSpecs(panel, series, opts.mode === 'nowcast');
  const horizonDates = futureDates(panel, opts.horizon);
  const ctx = buildContext(panel, series, horizonDates);

  // Candidate matrix over the observed panel only; forecast rows are built
  // later, after each recursive step updates the target history.
  const candidateMatrix: (number | null)[][] = panel.dates.map((_, i) => computeRow(specs, ctx, i));

  const n = panel.dates.length;
  // Train on at least 5 days, or half the history, whichever is larger. A
  // fixed 21-day warm-up means a 3-week user gets zero backtest points.
  const minTrain = Math.max(5, Math.min(opts.minTrain, Math.floor(n * 0.5)));
  if (n - minTrain < 2) {
    const v = verdictFor(null, series.observedCount);
    return {
      event: series.event,
      mode: opts.mode,
      verdict: v.verdict,
      verdictText: v.text,
      metrics: null,
      backtest: [],
      forecast: [],
      nextDay: null,
      selectedFeatures: [],
      observedDays: series.observedCount,
      coverage: series.coverage,
      lambda: 0,
      horizonError: [],
      warnings,
    };
  }

  // --- Penalty selection, by held-out skill only ---------------------------
  // A stride keeps this affordable on a phone; the final backtest runs at
  // full resolution once the penalty is fixed.
  const selectionStride = Math.max(1, Math.floor((n - minTrain) / 40));
  let lambda = opts.lambdaGrid[Math.floor(opts.lambdaGrid.length / 2)];
  let bestSkill = -Infinity;
  const grid = backtestGrid(
    panel,
    series,
    candidateMatrix,
    isBoolean,
    opts.lambdaGrid,
    minTrain,
    selectionStride
  );
  for (const candidate of opts.lambdaGrid) {
    const m = scoreOutcome(grid.get(candidate)!, isBoolean);
    if (m && Number.isFinite(m.skill) && m.skill > bestSkill) {
      bestSkill = m.skill;
      lambda = candidate;
    }
  }

  // --- Headline validation at horizon 1, full resolution -------------------
  const primary = backtest(panel, series, candidateMatrix, isBoolean, lambda, minTrain, 1, 1);
  const metrics = scoreOutcome(primary, isBoolean);
  const { verdict, text: verdictText } = verdictFor(metrics, series.observedCount);

  if (series.coverage < 0.5) {
    warnings.push(
      `You have recorded ${series.event.name} on ${(series.coverage * 100).toFixed(0)}% of days since you started tracking it. Sparse records make every estimate less certain.`
    );
  }
  if (panel.gapPolicy === 'active-days-are-no' && isBoolean) {
    warnings.push(
      'Days where you logged something else but left this untouched are counted as "no". Days you did not open the app at all are excluded.'
    );
  }

  // --- Per-horizon error, measured not assumed -----------------------------
  const horizonError: { horizon: number; medianAbsError: number; n: number }[] = [];
  const horizonAbsErrors = new Map<number, number[]>();
  const horizonStride = Math.max(1, Math.floor((n - minTrain) / 20));
  for (let h = 1; h <= opts.horizon; h++) {
    const out =
      h === 1
        ? primary
        : backtest(panel, series, candidateMatrix, isBoolean, lambda, minTrain, h, horizonStride);
    const errs = out.actual.map((a, i) => Math.abs(a - out.predicted[i]));
    horizonAbsErrors.set(h, errs);
    horizonError.push({
      horizon: h,
      medianAbsError: errs.length ? quantile(errs, 0.5) : NaN,
      n: errs.length,
    });
  }

  // --- Final model on all available history --------------------------------
  const finalDesign = prepareDesign(
    candidateMatrix,
    series.values,
    series.observed,
    n,
    featureBudget(series.observedCount)
  );
  if (!finalDesign) {
    return {
      event: series.event,
      mode: opts.mode,
      verdict: 'insufficient-data',
      verdictText: 'Could not build a usable feature set from this history.',
      metrics,
      backtest: primary.points,
      forecast: [],
      nextDay: null,
      selectedFeatures: [],
      observedDays: series.observedCount,
      coverage: series.coverage,
      lambda,
      horizonError,
      warnings,
    };
  }

  const finalModel: RidgeModel | LogisticModel | null = isBoolean
    ? fitLogistic(finalDesign.rows, finalDesign.targets, lambda)
    : fitRidge(finalDesign.rows, finalDesign.targets, lambda);

  if (!finalModel) {
    return {
      event: series.event,
      mode: opts.mode,
      verdict: 'insufficient-data',
      verdictText: 'The model did not converge on this history.',
      metrics,
      backtest: primary.points,
      forecast: [],
      nextDay: null,
      selectedFeatures: [],
      observedDays: series.observedCount,
      coverage: series.coverage,
      lambda,
      horizonError,
      warnings,
    };
  }

  const selectedFeatures = finalDesign.keep
    .map((j, k) => ({
      key: specs[j].key,
      label: specs[j].label,
      group: specs[j].group,
      coefficient: finalModel.coefficients[k],
    }))
    .sort((a, b) => Math.abs(b.coefficient) - Math.abs(a.coefficient));

  // --- Recursive forecast over the horizon ---------------------------------
  // Predictions are appended to the target history so that lag features
  // remain defined for the following day. Bands come from the measured
  // backtest error at that specific horizon.
  const baselineValue = mean(finalDesign.targets);
  const forecast: PredictionPoint[] = [];

  if (verdict === 'no-signal') {
    // Nothing beat guessing, so guess, and say so. Suppressing the projection
    // entirely leaves a line that stops dead at today, which reads as a bug
    // rather than as an answer. The band comes from how wrong the average
    // itself was on held-out days.
    const baselineErrors = primary.actual.map((a, i) => Math.abs(a - primary.baseline[i]));
    const spread = baselineErrors.length ? quantile(baselineErrors, 0.8) : 0;
    for (let h = 1; h <= opts.horizon; h++) {
      const dayIndex = n + h - 1;
      forecast.push({
        date: ctx.dates[dayIndex],
        dayName: DAY_NAMES[ctx.dayOfWeek[dayIndex]],
        value: baselineValue,
        lower: isBoolean ? Math.max(0, baselineValue - spread) : floorAt(baselineValue - spread),
        upper: isBoolean ? Math.min(1, baselineValue + spread) : baselineValue + spread,
        horizon: h,
        baseline: baselineValue,
        drivers: [],
        isBaselineOnly: true,
      });
    }
  } else if (verdict !== 'insufficient-data') {
    for (let h = 1; h <= opts.horizon; h++) {
      const dayIndex = n + h - 1;
      const candidateRow = computeRow(specs, ctx, dayIndex);
      const row = projectRow(finalDesign, candidateRow);

      const rawValue = isBoolean
        ? predictLogistic(finalModel as LogisticModel, row)
        : predictRidge(finalModel as RidgeModel, row);
      // A linear model will happily predict -0.3 drinks. Floor the point
      // estimate, not just the interval around it.
      const value = isBoolean ? rawValue : floorAt(rawValue);

      // Feed the prediction back so day h+1's lag features are computable.
      ctx.target[dayIndex] = value;

      const errs = horizonAbsErrors.get(h) ?? [];
      // 80% band from the empirical error distribution at this horizon;
      // fall back to a widened horizon-1 band when a horizon has too few
      // backtest points of its own.
      const fallback = horizonAbsErrors.get(1) ?? [];
      const source = errs.length >= 8 ? errs : fallback;
      const spread = source.length
        ? quantile(source, 0.8) * (errs.length >= 8 ? 1 : Math.sqrt(h))
        : 0;

      const lower = isBoolean ? Math.max(0, value - spread) : floorAt(value - spread);
      const upper = isBoolean ? Math.min(1, value + spread) : value + spread;

      forecast.push({
        date: ctx.dates[dayIndex],
        dayName: DAY_NAMES[ctx.dayOfWeek[dayIndex]],
        value,
        lower,
        upper,
        horizon: h,
        baseline: baselineValue,
        drivers: buildDrivers(specs, finalDesign, finalModel, row),
        isBaselineOnly: false,
      });
    }
  }

  return {
    event: series.event,
    mode: opts.mode,
    verdict,
    verdictText,
    metrics,
    backtest: primary.points,
    forecast,
    nextDay: forecast[0] ?? null,
    selectedFeatures,
    observedDays: series.observedCount,
    coverage: series.coverage,
    lambda,
    horizonError,
    warnings,
  };
}

/** Cheap ranking pass: which events are predictable at all? */
export function rankPredictability(
  panel: Panel,
  options: Partial<EngineOptions> = {}
): { event: Event; skill: number; verdict: Verdict }[] {
  const out: { event: Event; skill: number; verdict: Verdict }[] = [];
  for (const s of panel.series) {
    if (s.event.type === 'string') continue;
    const a = analyzeTarget(panel, s.event.id, { ...options, horizon: 1 });
    if (!a) continue;
    out.push({ event: s.event, skill: a.metrics?.skill ?? 0, verdict: a.verdict });
  }
  return out.sort((a, b) => b.skill - a.skill);
}

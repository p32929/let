/**
 * Hypothesis tests and effect sizes.
 *
 * Every test returns an effect size with a confidence interval alongside the
 * p-value, because an effect size is what the user actually wants to read and
 * a p-value alone says nothing about magnitude. Sample sizes are always
 * reported so a claim can never be detached from the evidence behind it.
 */
import {
  normalQuantile,
  tTwoSided,
  chi2UpperTail,
  fUpperTail,
  logChoose,
  normalCdf,
} from './distributions';
import { mean, variance, rank, dot } from './linalg';

export interface Interval {
  lo: number;
  hi: number;
}

/** Wilson score interval for a binomial proportion. Correct at small n, unlike normal approx. */
export function wilsonInterval(successes: number, n: number, conf = 0.95): Interval {
  if (n === 0) return { lo: 0, hi: 1 };
  const z = normalQuantile(1 - (1 - conf) / 2);
  const p = successes / n;
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const center = (p + z2 / (2 * n)) / denom;
  const halfWidth = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom;
  return { lo: Math.max(0, center - halfWidth), hi: Math.min(1, center + halfWidth) };
}

export interface TTestResult {
  t: number;
  df: number;
  p: number;
  meanA: number;
  meanB: number;
  diff: number;
  /**
   * Null when the interval is undefined, which happens when both groups are
   * perfectly constant. The difference is still real and still reported; it
   * simply has no estimable spread.
   */
  diffCI: Interval | null;
  cohensD: number;
  nA: number;
  nB: number;
  /** Which test produced `p`. */
  method: 'welch' | 'exact-permutation';
}

/**
 * Welch's two-sample t-test (unequal variances). Welch rather than Student
 * because habit data routinely has very different spread between groups.
 */
export function welchTTest(a: number[], b: number[], conf = 0.95): TTestResult | null {
  const nA = a.length;
  const nB = b.length;
  if (nA < 2 || nB < 2) return null;

  const mA = mean(a);
  const mB = mean(b);
  const vA = variance(a);
  const vB = variance(b);
  const se2 = vA / nA + vB / nB;
  if (se2 <= 0) return null;
  const se = Math.sqrt(se2);

  // Welch-Satterthwaite degrees of freedom
  const df = (se2 * se2) / ((vA * vA) / (nA * nA * (nA - 1)) + (vB * vB) / (nB * nB * (nB - 1)));
  if (!Number.isFinite(df) || df <= 0) return null;

  const diff = mA - mB;
  const t = diff / se;
  const crit = Math.abs(normalQuantile(1 - (1 - conf) / 2));
  // Use the t quantile for the interval; approximate with normal for large df.
  const tCrit = df > 200 ? crit : tQuantile(1 - (1 - conf) / 2, df);

  // Pooled SD for Cohen's d
  const pooledSd = Math.sqrt(((nA - 1) * vA + (nB - 1) * vB) / (nA + nB - 2));

  return {
    t,
    df,
    p: tTwoSided(t, df),
    meanA: mA,
    meanB: mB,
    diff,
    diffCI: { lo: diff - tCrit * se, hi: diff + tCrit * se },
    cohensD: pooledSd > 1e-12 ? diff / pooledSd : 0,
    nA,
    nB,
    method: 'welch',
  };
}

/** Number of ways to choose k from n, as a float; Infinity if it overflows. */
function combinations(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 1; i <= Math.min(k, n - k); i++) {
    r = (r * (n - i + 1)) / i;
    if (!Number.isFinite(r) || r > 1e9) return Infinity;
  }
  return r;
}

/**
 * Exact two-sided permutation p-value for a difference in means.
 *
 * Enumerates every way of splitting the pooled values into groups of the
 * observed sizes and counts how often the split produces a mean difference at
 * least as extreme as the one observed. Makes no distributional assumption and
 * stays valid at n=4, where a t-test is either meaningless or undefined.
 *
 * Returns null when the enumeration would be too large; the caller then falls
 * back to Welch, which is well behaved at those sample sizes anyway.
 */
export function permutationMeanP(a: number[], b: number[], maxSplits = 200000): number | null {
  const nA = a.length;
  const nB = b.length;
  const n = nA + nB;
  if (nA < 1 || nB < 1) return null;
  if (combinations(n, nA) > maxSplits) return null;

  const pooled = [...a, ...b];
  const total = pooled.reduce((x, y) => x + y, 0);
  const observed = Math.abs(a.reduce((x, y) => x + y, 0) / nA - b.reduce((x, y) => x + y, 0) / nB);

  let extreme = 0;
  let count = 0;
  const idx = new Array(nA).fill(0).map((_, i) => i);

  // Iterate over index combinations in lexicographic order.
  for (;;) {
    let sumA = 0;
    for (const i of idx) sumA += pooled[i];
    const diff = Math.abs(sumA / nA - (total - sumA) / nB);
    // Tolerance so float noise cannot exclude the observed split itself.
    if (diff >= observed - 1e-12) extreme++;
    count++;

    let j = nA - 1;
    while (j >= 0 && idx[j] === n - nA + j) j--;
    if (j < 0) break;
    idx[j]++;
    for (let k = j + 1; k < nA; k++) idx[k] = idx[k - 1] + 1;
  }

  return count === 0 ? null : Math.min(1, extreme / count);
}

/**
 * Difference-in-means test that stays correct at small n.
 *
 * Below the exactness threshold the p-value comes from the exact permutation
 * distribution; above it, Welch. This is what lets a 5-day comparison produce
 * an honest number instead of either a fabricated certainty or nothing at all.
 */
export function meanDifferenceTest(
  a: number[],
  b: number[],
  conf = 0.95,
  exactBelow = 22
): TTestResult | null {
  const nA = a.length;
  const nB = b.length;
  if (nA < 1 || nB < 1) return null;

  const welch = welchTTest(a, b, conf);

  if (nA + nB <= exactBelow) {
    const exact = permutationMeanP(a, b);
    if (exact !== null) {
      const mA = mean(a);
      const mB = mean(b);
      if (welch) return { ...welch, p: exact, method: 'exact-permutation' };
      // Both groups constant: Welch is undefined, the difference is not.
      if (Math.abs(mA - mB) > 1e-12) {
        return {
          t: NaN,
          df: NaN,
          p: exact,
          meanA: mA,
          meanB: mB,
          diff: mA - mB,
          diffCI: null,
          cohensD: 0,
          nA,
          nB,
          method: 'exact-permutation',
        };
      }
    }
  }
  return welch;
}

/** t quantile by bisection on the two-sided tail. */
export function tQuantile(p: number, df: number): number {
  const alpha = 2 * (1 - p);
  let lo = 0;
  let hi = 1e4;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (tTwoSided(mid, df) > alpha) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export interface ProportionTestResult {
  /** P(outcome | condition true) */
  rateExposed: number;
  /** P(outcome | condition false) */
  rateUnexposed: number;
  riskDifference: number;
  riskDifferenceCI: Interval;
  riskRatio: number;
  oddsRatio: number;
  p: number;
  /** Which test actually produced p. */
  method: 'fisher' | 'chi-square';
  nExposed: number;
  nUnexposed: number;
  table: { a: number; b: number; c: number; d: number };
}

/**
 * 2x2 association test.
 * a = condition true & outcome true b = condition true & outcome false
 * c = condition false & outcome true d = condition false & outcome false
 *
 * Uses Fisher's exact test when any expected cell is small (the usual case for
 * a few weeks of habit data), chi-square with Yates' correction otherwise.
 */
export function proportionTest(
  a: number,
  b: number,
  c: number,
  d: number
): ProportionTestResult | null {
  const nExposed = a + b;
  const nUnexposed = c + d;
  const n = nExposed + nUnexposed;
  if (nExposed === 0 || nUnexposed === 0 || n === 0) return null;

  const rateExposed = a / nExposed;
  const rateUnexposed = c / nUnexposed;
  const riskDifference = rateExposed - rateUnexposed;

  // Newcombe's hybrid-score interval for the difference of two proportions.
  const wE = wilsonInterval(a, nExposed);
  const wU = wilsonInterval(c, nUnexposed);
  const riskDifferenceCI: Interval = {
    lo:
      rateExposed -
      rateUnexposed -
      Math.sqrt((rateExposed - wE.lo) ** 2 + (wU.hi - rateUnexposed) ** 2),
    hi:
      rateExposed -
      rateUnexposed +
      Math.sqrt((wE.hi - rateExposed) ** 2 + (rateUnexposed - wU.lo) ** 2),
  };

  // Decide the test from the smallest expected cell count.
  const rowOutcome = a + c;
  const minExpected = Math.min(
    (nExposed * rowOutcome) / n,
    (nExposed * (b + d)) / n,
    (nUnexposed * rowOutcome) / n,
    (nUnexposed * (b + d)) / n
  );

  let p: number;
  let method: 'fisher' | 'chi-square';
  if (minExpected < 5 || n < 40) {
    p = fisherExactTwoSided(a, b, c, d);
    method = 'fisher';
  } else {
    const num = Math.abs(a * d - b * c) - n / 2;
    const chi2 = num <= 0 ? 0 : (n * num * num) / (nExposed * nUnexposed * rowOutcome * (b + d));
    p = chi2UpperTail(chi2, 1);
    method = 'chi-square';
  }

  // Haldane-Anscombe correction keeps the ratios finite with a zero cell.
  const oddsRatio = ((a + 0.5) * (d + 0.5)) / ((b + 0.5) * (c + 0.5));

  return {
    rateExposed,
    rateUnexposed,
    riskDifference,
    riskDifferenceCI,
    riskRatio: rateUnexposed > 0 ? rateExposed / rateUnexposed : Infinity,
    oddsRatio,
    p,
    method,
    nExposed,
    nUnexposed,
    table: { a, b, c, d },
  };
}

/**
 * Two-sided Fisher exact test: sum the hypergeometric probability of every
 * table at least as extreme as the observed one, with margins fixed.
 */
export function fisherExactTwoSided(a: number, b: number, c: number, d: number): number {
  const row1 = a + b;
  const row2 = c + d;
  const col1 = a + c;
  const n = row1 + row2;

  const logProb = (x: number) =>
    logChoose(row1, x) + logChoose(row2, col1 - x) - logChoose(n, col1);

  const observed = logProb(a);
  const lo = Math.max(0, col1 - row2);
  const hi = Math.min(row1, col1);

  // Relative tolerance guards against float noise excluding the observed table.
  const tol = 1e-9;
  let total = 0;
  for (let x = lo; x <= hi; x++) {
    const lp = logProb(x);
    if (lp <= observed + tol) total += Math.exp(lp);
  }
  return Math.min(1, total);
}

export interface CorrelationResult {
  r: number;
  p: number;
  n: number;
  ci: Interval;
  kind: 'pearson' | 'spearman';
}

/** Pearson correlation with Fisher z-transform CI. */
export function pearson(x: number[], y: number[], conf = 0.95): CorrelationResult | null {
  const n = Math.min(x.length, y.length);
  if (n < 4) return null;
  const mx = mean(x);
  const my = mean(y);
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = x[i] - mx;
    const dy = y[i] - my;
    sxy += dx * dy;
    sxx += dx * dx;
    syy += dy * dy;
  }
  if (sxx <= 1e-12 || syy <= 1e-12) return null;
  const r = Math.max(-1, Math.min(1, sxy / Math.sqrt(sxx * syy)));

  const df = n - 2;
  const t = r * Math.sqrt(df / Math.max(1e-12, 1 - r * r));
  return { r, p: tTwoSided(t, df), n, ci: fisherZInterval(r, n, conf), kind: 'pearson' };
}

/**
 * Exact two-sided p-value for Spearman's rho by enumerating permutations.
 * Only viable for tiny n, which is exactly where it is needed: the
 * t-approximation divides by (1 - r^2) and blows up to p=0 when n is small
 * enough for a perfect monotone relationship to arise by chance.
 */
export function spearmanExactP(n: number, rho: number): number | null {
  if (n < 2 || n > 8) return null;
  const base = Array.from({ length: n }, (_, i) => i + 1);

  // Spearman on ranks reduces to a function of sum of squared rank differences.
  const denom = n * (n * n - 1);
  const target = Math.abs(rho) - 1e-12;

  let extreme = 0;
  let total = 0;
  const perm = [...base];

  const permute = (k: number) => {
    if (k === n) {
      let d2 = 0;
      for (let i = 0; i < n; i++) d2 += (base[i] - perm[i]) ** 2;
      const r = 1 - (6 * d2) / denom;
      if (Math.abs(r) >= target) extreme++;
      total++;
      return;
    }
    for (let i = k; i < n; i++) {
      [perm[k], perm[i]] = [perm[i], perm[k]];
      permute(k + 1);
      [perm[k], perm[i]] = [perm[i], perm[k]];
    }
  };
  permute(0);

  return total === 0 ? null : Math.min(1, extreme / total);
}

/** Spearman rank correlation , robust to outliers and monotone-but-nonlinear shapes. */
export function spearman(x: number[], y: number[], conf = 0.95): CorrelationResult | null {
  const n = Math.min(x.length, y.length);
  if (n < 4) return null;
  const res = pearson(rank(x.slice(0, n)), rank(y.slice(0, n)), conf);
  if (!res) return null;

  // At tiny n the t-approximation is unusable (p collapses to 0 at |r|=1).
  const exact = spearmanExactP(n, res.r);
  return { ...res, p: exact ?? res.p, kind: 'spearman' };
}

/** Fisher z-transform confidence interval for a correlation. */
export function fisherZInterval(r: number, n: number, conf = 0.95): Interval {
  if (n < 4) return { lo: -1, hi: 1 };
  const rc = Math.max(-0.999999, Math.min(0.999999, r));
  const z = 0.5 * Math.log((1 + rc) / (1 - rc));
  const se = 1 / Math.sqrt(n - 3);
  const crit = normalQuantile(1 - (1 - conf) / 2);
  const lo = z - crit * se;
  const hi = z + crit * se;
  return { lo: Math.tanh(lo), hi: Math.tanh(hi) };
}

export interface AnovaResult {
  f: number;
  p: number;
  df1: number;
  df2: number;
  /** Proportion of variance explained by group membership. */
  etaSquared: number;
  groupMeans: { label: string; mean: number; n: number }[];
  grandMean: number;
}

/**
 * One-way ANOVA across k groups. Used for day-of-week and categorical effects
 * (e.g. "does the day of the week explain variance in sleep?").
 */
export function oneWayAnova(groups: { label: string; values: number[] }[]): AnovaResult | null {
  const usable = groups.filter((g) => g.values.length >= 2);
  if (usable.length < 2) return null;

  const all = usable.flatMap((g) => g.values);
  const n = all.length;
  const k = usable.length;
  if (n - k <= 0) return null;

  const grandMean = mean(all);
  let ssBetween = 0;
  let ssWithin = 0;
  for (const g of usable) {
    const m = mean(g.values);
    ssBetween += g.values.length * (m - grandMean) ** 2;
    for (const v of g.values) ssWithin += (v - m) ** 2;
  }
  const ssTotal = ssBetween + ssWithin;
  if (ssWithin <= 1e-12) return null;

  const df1 = k - 1;
  const df2 = n - k;
  const f = ssBetween / df1 / (ssWithin / df2);

  return {
    f,
    p: fUpperTail(f, df1, df2),
    df1,
    df2,
    etaSquared: ssTotal > 0 ? ssBetween / ssTotal : 0,
    groupMeans: usable.map((g) => ({ label: g.label, mean: mean(g.values), n: g.values.length })),
    grandMean,
  };
}

export interface Chi2Result {
  chi2: number;
  p: number;
  df: number;
  /** Cramér's V, an effect size in [0,1]. */
  cramersV: number;
  n: number;
}

/** Chi-square test of independence on an r x c contingency table. */
export function chiSquareIndependence(table: number[][]): Chi2Result | null {
  const rows = table.length;
  if (rows < 2) return null;
  const cols = table[0].length;
  if (cols < 2) return null;

  const rowSums = table.map((r) => r.reduce((a, b) => a + b, 0));
  const colSums = new Array(cols).fill(0);
  for (const r of table) for (let j = 0; j < cols; j++) colSums[j] += r[j];
  const n = rowSums.reduce((a, b) => a + b, 0);
  if (n === 0) return null;

  let chi2 = 0;
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const expected = (rowSums[i] * colSums[j]) / n;
      if (expected <= 0) continue;
      chi2 += (table[i][j] - expected) ** 2 / expected;
    }
  }
  const df = (rows - 1) * (cols - 1);
  return {
    chi2,
    p: chi2UpperTail(chi2, df),
    df,
    cramersV: Math.sqrt(chi2 / (n * Math.min(rows - 1, cols - 1))),
    n,
  };
}

/**
 * Benjamini-Hochberg false discovery rate control.
 *
 * This is the part the old engine had no analogue for. Mining every pair of
 * events across several test families runs hundreds of hypotheses, so at
 * alpha=0.05 roughly one in twenty "findings" is noise by construction.
 * Returns a q-value per input p-value: the expected proportion of false
 * discoveries if you accept everything at or below it. Monotone by
 * construction (step-up enforcement), so q is never below a smaller p's q.
 */
export function benjaminiHochberg(pValues: number[]): number[] {
  const m = pValues.length;
  if (m === 0) return [];
  const order = pValues.map((p, i) => ({ p, i })).sort((a, b) => a.p - b.p);

  const q = new Array(m).fill(1);
  let running = 1;
  for (let k = m - 1; k >= 0; k--) {
    const raw = (order[k].p * m) / (k + 1);
    running = Math.min(running, raw);
    q[order[k].i] = Math.min(1, running);
  }
  return q;
}

/** Autocorrelation of a series at a given lag , detects weekly rhythm. */
export function autocorrelation(v: number[], lag: number): number | null {
  if (lag <= 0 || v.length <= lag + 2) return null;
  const m = mean(v);
  let num = 0;
  let den = 0;
  for (let i = 0; i < v.length; i++) {
    const d = v[i] - m;
    den += d * d;
    if (i + lag < v.length) num += d * (v[i + lag] - m);
  }
  return den > 1e-12 ? num / den : null;
}

/**
 * Mann-Kendall trend test: is the series monotonically drifting over time?
 * Nonparametric, so it survives outliers and non-normal habit data.
 */
export function mannKendallTrend(v: number[]): { tau: number; p: number; n: number } | null {
  const n = v.length;
  if (n < 8) return null;
  let s = 0;
  for (let i = 0; i < n - 1; i++) for (let j = i + 1; j < n; j++) s += Math.sign(v[j] - v[i]);

  // Variance with a tie correction.
  const counts = new Map<number, number>();
  for (const x of v) counts.set(x, (counts.get(x) ?? 0) + 1);
  let tieTerm = 0;
  for (const c of counts.values()) tieTerm += c * (c - 1) * (2 * c + 5);
  const varS = (n * (n - 1) * (2 * n + 5) - tieTerm) / 18;
  if (varS <= 0) return null;

  const z = s > 0 ? (s - 1) / Math.sqrt(varS) : s < 0 ? (s + 1) / Math.sqrt(varS) : 0;
  return {
    tau: s / ((n * (n - 1)) / 2),
    p: 2 * (1 - normalCdf(Math.abs(z))),
    n,
  };
}

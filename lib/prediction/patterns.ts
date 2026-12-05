/**
 * Pattern mining with false-discovery-rate control.
 *
 * The design rule here is that a pattern is a *comparison*, never a summary.
 * "Sleep 4-9h, coffee 0-5" is a description of a column; "you sleep 2.1h
 * longer at weekends (95% CI 1.8-2.4, n=186, q<0.001)" is a finding. Every
 * finding below carries an effect size, an interval, its sample size, and a
 * q-value.
 *
 * Because the miner runs hundreds of hypotheses across several families, raw
 * p-values are meaningless on their own , at alpha=0.05 roughly one in twenty
 * would clear the bar by chance. Benjamini-Hochberg is applied across the
 * whole batch, and findings are ranked by effect size rather than by p-value
 * so that a tiny-but-certain effect cannot masquerade as an important one.
 */
import type { Event } from '@/types/events';
import type { Panel, EventSeries } from './dataset';
import { hasTag } from './dataset';
import { DAY_NAMES, DAY_SHORT, MONTH_NAMES } from './features';
import {
  meanDifferenceTest,
  proportionTest,
  spearman,
  oneWayAnova,
  chiSquareIndependence,
  benjaminiHochberg,
  autocorrelation,
  mannKendallTrend,
  wilsonInterval,
  type Interval,
} from '@/lib/stats/tests';
import { mean, quantile, variance } from '@/lib/stats/linalg';
import { parseISO, getDate, getMonth } from 'date-fns';

export type FindingFamily =
  | 'weekday'
  | 'co-occurrence'
  | 'leading-indicator'
  | 'dose-response'
  | 'trend'
  | 'rhythm'
  | 'calendar';

export type EffectKind =
  | 'mean-difference'
  | 'rate-difference'
  | 'correlation'
  | 'variance-explained'
  | 'slope';

/**
 * How much weight a finding can carry.
 *
 * confirmed - survived Benjamini-Hochberg across every hypothesis tested.
 * Safe to act on.
 * emerging - significant on its own (p <= 0.05) but not after correcting
 * for how many relationships were examined. Real often enough to
 * show, not often enough to bet on.
 * early - a difference visible in the data with too few days to test.
 * Reported as an observation, never as a claim.
 */
export type EvidenceTier = 'confirmed' | 'emerging' | 'early';

export const TIER_LABEL: Record<EvidenceTier, string> = {
  confirmed: 'Confirmed',
  emerging: 'Emerging',
  early: 'Early signal',
};

export const TIER_BLURB: Record<EvidenceTier, string> = {
  confirmed: 'Held up after accounting for every relationship checked. Strong enough to act on.',
  emerging:
    'Clear on its own, but not yet strong enough to rule out coincidence given how many things were compared. Keep tracking.',
  early:
    'Visible in your data, but on too few days to test. Treat it as something to watch, not a conclusion.',
};

export interface Evidence {
  label: string;
  value: string;
  n?: number;
}

/**
 * What else was true about the days a finding rests on.
 *
 * A finding like "your mood is better at weekends" is the start of a question,
 * not the end of one. The days in that group differ from the rest in other
 * recorded ways too, and naming the largest of those differences is usually
 * what turns a statistic into something a person can act on.
 */
export interface FindingContext {
  eventId: number;
  color: string;
  /** A finished clause, e.g. "you were never in the office". */
  text: string;
}

export interface Finding {
  id: string;
  family: FindingFamily;
  /** The headline sentence. */
  statement: string;
  /** What was compared against what. */
  comparison: string;
  effectKind: EffectKind;
  /** Signed magnitude in the target's own units (or correlation units). */
  effect: number;
  effectDisplay: string;
  ci: Interval | null;
  /**
   * The interval already formatted in the same units as `effectDisplay`.
   * Derived centrally so a family cannot report an effect in percentage points
   * and an interval in proportions, which is the kind of mismatch that makes a
   * number untrustworthy.
   */
  ciDisplay: string | null;
  /** Total observations supporting the finding. */
  n: number;
  p: number;
  /** FDR-adjusted p-value. */
  q: number;
  testName: string;
  /** How much the finding can be trusted. */
  tier: EvidenceTier;
  /** Smallest group the comparison rests on. */
  minGroupSize: number;
  /** What else was distinctive about those days. */
  context: FindingContext[];
  /** Day indices the subject group covers, when the finding has one. */
  days?: number[];
  /** Rows shown under the finding as its evidence trail. */
  evidence: Evidence[];
  events: Event[];
  /** Normalised 0-1 importance used for ordering and bar widths. */
  magnitude: number;
}

interface RawFinding
  extends Omit<Finding, 'q' | 'magnitude' | 'tier' | 'minGroupSize' | 'ciDisplay' | 'context'> {
  /** Day indices the finding's subject group covers, if it has one. */
  days?: number[];
  /** Day indices it was compared against. Defaults to every other known day. */
  vsDays?: number[];
}

/**
 * Floors, not confidence gates.
 *
 * A comparison needs two observations per side to exist at all, and a
 * correlation needs four points. Below that there is literally nothing to
 * compute. Everything above that floor gets computed and then *tiered* by how
 * much it can be trusted, rather than silently withheld. Suppressing a real
 * 3-day observation and showing a blank screen is not caution, it is just a
 * worse product: the user can see their own data, so pretending there is
 * nothing there reads as broken.
 */
/** Names the test that actually ran, including its statistic where one exists. */
function describeTest(t: {
  method: string;
  t: number;
  df: number;
  nA: number;
  nB: number;
}): string {
  return t.method === 'exact-permutation'
    ? `Exact permutation test (every way of splitting ${t.nA + t.nB} days)`
    : `Welch t-test (t=${t.t.toFixed(2)}, df=${t.df.toFixed(1)})`;
}

/** Emits the CI evidence row only when an interval could be estimated. */
function ciEvidence(ci: Interval | null): Evidence[] {
  return ci && Number.isFinite(ci.lo) && Number.isFinite(ci.hi)
    ? [{ label: 'Likely size of the difference', value: `${fmtNum(ci.lo)} to ${fmtNum(ci.hi)}` }]
    : [];
}

function capitalise(v: string): string {
  return v.length === 0 ? v : v[0].toUpperCase() + v.slice(1);
}

const MIN_GROUP = 2;
const MIN_PAIRS = 4;
const fmtNum = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(2));
const fmtPct = (v: number) => `${(v * 100).toFixed(0)}%`;
const fmtSigned = (v: number) => `${v >= 0 ? '+' : ''}${fmtNum(v)}`;

function unitSuffix(e: Event): string {
  return e.unit ? ` ${e.unit}` : '';
}

/** Observed numeric pairs for two series on days where both are known. */
function pairedValues(
  a: EventSeries,
  b: EventSeries
): { x: number[]; y: number[]; days: number[] } {
  const x: number[] = [];
  const y: number[] = [];
  const days: number[] = [];
  for (let i = 0; i < a.values.length; i++) {
    if (!a.observed[i] || !b.observed[i]) continue;
    const av = a.values[i];
    const bv = b.values[i];
    if (av === null || bv === null) continue;
    x.push(av);
    y.push(bv);
    days.push(i);
  }
  return { x, y, days };
}

/** Split a numeric target by a boolean condition, with an optional lag. */
function splitByCondition(
  condition: EventSeries,
  target: EventSeries,
  lag: number
): { whenTrue: number[]; whenFalse: number[]; trueDays: number[]; falseDays: number[] } {
  const whenTrue: number[] = [];
  const whenFalse: number[] = [];
  const trueDays: number[] = [];
  const falseDays: number[] = [];
  for (let i = lag; i < target.values.length; i++) {
    const ci = i - lag;
    if (!condition.observed[ci] || !target.observed[i]) continue;
    const cv = condition.values[ci];
    const tv = target.values[i];
    if (cv === null || tv === null) continue;
    if (cv > 0.5) {
      whenTrue.push(tv);
      trueDays.push(ci);
    } else {
      whenFalse.push(tv);
      falseDays.push(ci);
    }
  }
  return { whenTrue, whenFalse, trueDays, falseDays };
}

// ---------------------------------------------------------------------------
// Families
// ---------------------------------------------------------------------------

/** Does the day of the week explain this event? */
function weekdayFindings(panel: Panel): RawFinding[] {
  const out: RawFinding[] = [];

  for (const s of panel.series) {
    if (s.event.type === 'string') continue;

    const groups: { label: string; values: number[] }[] = DAY_NAMES.map((label) => ({
      label,
      values: [] as number[],
    }));
    for (let i = 0; i < s.values.length; i++) {
      if (!s.observed[i] || s.values[i] === null) continue;
      groups[panel.dayOfWeek[i]].values.push(s.values[i] as number);
    }

    const usable = groups.filter((g) => g.values.length >= MIN_GROUP);
    if (usable.length < 3) continue;

    const anova = oneWayAnova(usable);
    if (!anova) continue;

    const sorted = [...anova.groupMeans].sort((a, b) => b.mean - a.mean);
    const best = sorted[0];
    const worst = sorted[sorted.length - 1];
    const isBool = s.event.type === 'boolean';

    out.push({
      id: `weekday:${s.event.id}`,
      family: 'weekday',
      statement: isBool
        ? `${s.event.name} depends on the day of the week: ${fmtPct(best.mean)} of ${best.label}s versus ${fmtPct(worst.mean)} of ${worst.label}s`
        : `${s.event.name} depends on the day of the week: ${fmtNum(best.mean)}${unitSuffix(s.event)} on ${best.label}s versus ${fmtNum(worst.mean)}${unitSuffix(s.event)} on ${worst.label}s`,
      comparison: `${best.label} vs ${worst.label}`,
      effectKind: 'variance-explained',
      effect: anova.etaSquared,
      effectDisplay: `${fmtPct(anova.etaSquared)} of the variation explained`,
      ci: null,
      n: anova.df2 + anova.df1 + 1,
      p: anova.p,
      testName: `One-way ANOVA across ${usable.length} weekdays (F(${anova.df1},${anova.df2})=${anova.f.toFixed(2)})`,
      evidence: anova.groupMeans
        .slice()
        .sort((a, b) => DAY_NAMES.indexOf(a.label) - DAY_NAMES.indexOf(b.label))
        .map((g) => ({
          label: DAY_SHORT[DAY_NAMES.indexOf(g.label)],
          value: isBool ? fmtPct(g.mean) : fmtNum(g.mean) + unitSuffix(s.event),
          n: g.n,
        })),
      events: [s.event],
    });
  }

  return out;
}

/** Same-day association between two events. */
function coOccurrenceFindings(panel: Panel): RawFinding[] {
  const out: RawFinding[] = [];
  const series = panel.series;

  for (let a = 0; a < series.length; a++) {
    for (let b = 0; b < series.length; b++) {
      if (a === b) continue;
      const cond = series[a];
      const targ = series[b];

      // boolean condition -> numeric target: Welch's t-test
      if (cond.event.type === 'boolean' && targ.event.type === 'number') {
        const { whenTrue, whenFalse, trueDays, falseDays } = splitByCondition(cond, targ, 0);
        if (whenTrue.length < MIN_GROUP || whenFalse.length < MIN_GROUP) continue;
        const t = meanDifferenceTest(whenTrue, whenFalse);
        if (!t) continue;

        out.push({
          id: `cooc:${cond.event.id}->${targ.event.id}`,
          family: 'co-occurrence',
          statement: `On days with ${cond.event.name}, ${targ.event.name} is ${fmtNum(Math.abs(t.diff))}${unitSuffix(targ.event)} ${t.diff > 0 ? 'higher' : 'lower'}`,
          comparison: `with ${cond.event.name} (n=${t.nA}) vs without (n=${t.nB})`,
          effectKind: 'mean-difference',
          effect: t.diff,
          effectDisplay: `${fmtSigned(t.diff)}${unitSuffix(targ.event)}`,
          ci: t.diffCI,
          n: t.nA + t.nB,
          p: t.p,
          testName: describeTest(t),
          evidence: [
            {
              label: `When ${cond.event.name}`,
              value: fmtNum(t.meanA) + unitSuffix(targ.event),
              n: t.nA,
            },
            { label: `When not`, value: fmtNum(t.meanB) + unitSuffix(targ.event), n: t.nB },
            ...ciEvidence(t.diffCI),
          ],
          events: [cond.event, targ.event],
          days: trueDays,
          vsDays: falseDays,
        });
        continue;
      }

      // boolean -> boolean: 2x2 association. Only one direction to avoid
      // reporting the identical table twice.
      if (cond.event.type === 'boolean' && targ.event.type === 'boolean' && a < b) {
        let tt = 0,
          tf = 0,
          ft = 0,
          ff = 0;
        for (let i = 0; i < cond.values.length; i++) {
          if (!cond.observed[i] || !targ.observed[i]) continue;
          const cv = cond.values[i];
          const tv = targ.values[i];
          if (cv === null || tv === null) continue;
          if (cv > 0.5) {
            if (tv > 0.5) tt++;
            else tf++;
          } else {
            if (tv > 0.5) ft++;
            else ff++;
          }
        }
        const test = proportionTest(tt, tf, ft, ff);
        if (!test || test.nExposed < MIN_GROUP || test.nUnexposed < MIN_GROUP) continue;

        out.push({
          id: `cooc2:${cond.event.id}->${targ.event.id}`,
          family: 'co-occurrence',
          statement: `You're ${test.riskDifference > 0 ? 'far more' : 'far less'} likely to record ${targ.event.name} on days with ${cond.event.name}: ${fmtPct(test.rateExposed)} against ${fmtPct(test.rateUnexposed)} otherwise`,
          comparison: `${cond.event.name} yes vs no`,
          effectKind: 'rate-difference',
          effect: test.riskDifference,
          effectDisplay: `${fmtSigned(test.riskDifference * 100)} percentage points`,
          ci: test.riskDifferenceCI,
          n: test.nExposed + test.nUnexposed,
          p: test.p,
          testName:
            test.method === 'fisher' ? "Fisher's exact test" : `Chi-square with Yates' correction`,
          evidence: [
            {
              label: `${targ.event.name} when ${cond.event.name}`,
              value: fmtPct(test.rateExposed),
              n: test.nExposed,
            },
            {
              label: `${targ.event.name} when not`,
              value: fmtPct(test.rateUnexposed),
              n: test.nUnexposed,
            },
            { label: 'Odds ratio', value: test.oddsRatio.toFixed(2) },
          ],
          events: [cond.event, targ.event],
        });
        continue;
      }

      // numeric -> numeric: rank correlation, one direction only.
      if (cond.event.type === 'number' && targ.event.type === 'number' && a < b) {
        const { x, y } = pairedValues(cond, targ);
        if (x.length < MIN_PAIRS) continue;
        const sp = spearman(x, y);
        if (!sp) continue;

        out.push({
          id: `corr:${cond.event.id}-${targ.event.id}`,
          family: 'dose-response',
          statement: `${cond.event.name} and ${targ.event.name} move ${sp.r > 0 ? 'together' : 'in opposite directions'} (rank correlation ${sp.r.toFixed(2)})`,
          comparison: `${cond.event.name} vs ${targ.event.name}`,
          effectKind: 'correlation',
          effect: sp.r,
          effectDisplay: `r = ${sp.r.toFixed(2)}`,
          ci: sp.ci,
          n: sp.n,
          p: sp.p,
          testName: `Spearman rank correlation (n=${sp.n})`,
          evidence: [
            { label: 'Rank correlation', value: sp.r.toFixed(3) },
            { label: '95% CI', value: `${sp.ci.lo.toFixed(2)} to ${sp.ci.hi.toFixed(2)}` },
            { label: 'Days compared', value: String(sp.n) },
          ],
          events: [cond.event, targ.event],
        });
      }
    }
  }

  return out;
}

/** Does yesterday's value of one event predict today's value of another? */
function leadingIndicatorFindings(panel: Panel): RawFinding[] {
  const out: RawFinding[] = [];

  for (const cond of panel.series) {
    if (cond.event.type !== 'boolean') continue;
    for (const targ of panel.series) {
      if (targ.event.id === cond.event.id) continue;

      if (targ.event.type === 'number') {
        const { whenTrue, whenFalse, trueDays, falseDays } = splitByCondition(cond, targ, 1);
        if (whenTrue.length < MIN_GROUP || whenFalse.length < MIN_GROUP) continue;
        const t = meanDifferenceTest(whenTrue, whenFalse);
        if (!t) continue;

        out.push({
          id: `lead:${cond.event.id}->${targ.event.id}`,
          family: 'leading-indicator',
          statement: `The day after ${cond.event.name}, ${targ.event.name} is ${fmtNum(Math.abs(t.diff))}${unitSuffix(targ.event)} ${t.diff > 0 ? 'higher' : 'lower'}`,
          comparison: `day after ${cond.event.name} (n=${t.nA}) vs other days (n=${t.nB})`,
          effectKind: 'mean-difference',
          effect: t.diff,
          effectDisplay: `${fmtSigned(t.diff)}${unitSuffix(targ.event)}`,
          ci: t.diffCI,
          n: t.nA + t.nB,
          p: t.p,
          testName: `${describeTest(t)}, next-day values`,
          evidence: [
            {
              label: `Day after ${cond.event.name}`,
              value: fmtNum(t.meanA) + unitSuffix(targ.event),
              n: t.nA,
            },
            { label: 'Other days', value: fmtNum(t.meanB) + unitSuffix(targ.event), n: t.nB },
            ...ciEvidence(t.diffCI),
          ],
          events: [cond.event, targ.event],
          days: trueDays,
          vsDays: falseDays,
        });
      }

      if (targ.event.type === 'boolean') {
        let tt = 0,
          tf = 0,
          ft = 0,
          ff = 0;
        for (let i = 1; i < targ.values.length; i++) {
          if (!cond.observed[i - 1] || !targ.observed[i]) continue;
          const cv = cond.values[i - 1];
          const tv = targ.values[i];
          if (cv === null || tv === null) continue;
          if (cv > 0.5) {
            if (tv > 0.5) tt++;
            else tf++;
          } else {
            if (tv > 0.5) ft++;
            else ff++;
          }
        }
        const test = proportionTest(tt, tf, ft, ff);
        if (!test || test.nExposed < MIN_GROUP || test.nUnexposed < MIN_GROUP) continue;

        out.push({
          id: `lead2:${cond.event.id}->${targ.event.id}`,
          family: 'leading-indicator',
          statement: `The day after ${cond.event.name}, ${targ.event.name} happens ${fmtPct(test.rateExposed)} of the time, against ${fmtPct(test.rateUnexposed)} otherwise`,
          comparison: `day after ${cond.event.name} vs other days`,
          effectKind: 'rate-difference',
          effect: test.riskDifference,
          effectDisplay: `${fmtSigned(test.riskDifference * 100)} percentage points`,
          ci: test.riskDifferenceCI,
          n: test.nExposed + test.nUnexposed,
          p: test.p,
          testName:
            test.method === 'fisher' ? "Fisher's exact test (next day)" : 'Chi-square (next day)',
          evidence: [
            {
              label: `After ${cond.event.name}`,
              value: fmtPct(test.rateExposed),
              n: test.nExposed,
            },
            { label: 'Other days', value: fmtPct(test.rateUnexposed), n: test.nUnexposed },
          ],
          events: [cond.event, targ.event],
        });
      }
    }
  }

  return out;
}

/**
 * Dose-response: split a numeric event at its tertiles and compare the top
 * third against the bottom third. This is what the old engine's buckets were
 * reaching for before the merge step unioned them back together.
 */
function doseResponseFindings(panel: Panel): RawFinding[] {
  const out: RawFinding[] = [];

  for (const cond of panel.series) {
    if (cond.event.type !== 'number') continue;

    const observedVals: number[] = [];
    for (let i = 0; i < cond.values.length; i++) {
      if (cond.observed[i] && cond.values[i] !== null) observedVals.push(cond.values[i] as number);
    }
    if (observedVals.length < MIN_PAIRS * 2) continue;

    const lowCut = quantile(observedVals, 1 / 3);
    const highCut = quantile(observedVals, 2 / 3);
    if (!(highCut > lowCut)) continue; // too little spread to split

    for (const targ of panel.series) {
      if (targ.event.id === cond.event.id) continue;

      if (targ.event.type === 'number') {
        const low: number[] = [];
        const high: number[] = [];
        for (let i = 0; i < cond.values.length; i++) {
          if (!cond.observed[i] || !targ.observed[i]) continue;
          const cv = cond.values[i];
          const tv = targ.values[i];
          if (cv === null || tv === null) continue;
          if (cv <= lowCut) low.push(tv);
          else if (cv >= highCut) high.push(tv);
        }
        if (low.length < MIN_GROUP || high.length < MIN_GROUP) continue;
        const t = meanDifferenceTest(high, low);
        if (!t) continue;

        out.push({
          id: `dose:${cond.event.id}->${targ.event.id}`,
          family: 'dose-response',
          statement: `On your highest ${cond.event.name} days, ${targ.event.name} is ${fmtNum(Math.abs(t.diff))}${unitSuffix(targ.event)} ${t.diff > 0 ? 'higher' : 'lower'} than on your lowest`,
          comparison: `${cond.event.name} >= ${fmtNum(highCut)} vs <= ${fmtNum(lowCut)}`,
          effectKind: 'mean-difference',
          effect: t.diff,
          effectDisplay: `${fmtSigned(t.diff)}${unitSuffix(targ.event)}`,
          ci: t.diffCI,
          n: t.nA + t.nB,
          p: t.p,
          testName: `${describeTest(t)}, top vs bottom third of ${cond.event.name}`,
          evidence: [
            {
              label: `${cond.event.name} >= ${fmtNum(highCut)}`,
              value: fmtNum(t.meanA) + unitSuffix(targ.event),
              n: t.nA,
            },
            {
              label: `${cond.event.name} <= ${fmtNum(lowCut)}`,
              value: fmtNum(t.meanB) + unitSuffix(targ.event),
              n: t.nB,
            },
            ...ciEvidence(t.diffCI),
          ],
          events: [cond.event, targ.event],
        });
      }

      if (targ.event.type === 'boolean') {
        let hi1 = 0,
          hi0 = 0,
          lo1 = 0,
          lo0 = 0;
        for (let i = 0; i < cond.values.length; i++) {
          if (!cond.observed[i] || !targ.observed[i]) continue;
          const cv = cond.values[i];
          const tv = targ.values[i];
          if (cv === null || tv === null) continue;
          if (cv >= highCut) {
            if (tv > 0.5) hi1++;
            else hi0++;
          } else if (cv <= lowCut) {
            if (tv > 0.5) lo1++;
            else lo0++;
          }
        }
        const test = proportionTest(hi1, hi0, lo1, lo0);
        if (!test || test.nExposed < MIN_GROUP || test.nUnexposed < MIN_GROUP) continue;

        out.push({
          id: `dose2:${cond.event.id}->${targ.event.id}`,
          family: 'dose-response',
          statement: `On your highest ${cond.event.name} days, ${targ.event.name} happens ${fmtPct(test.rateExposed)} of the time, against ${fmtPct(test.rateUnexposed)} on your lowest`,
          comparison: `${cond.event.name} >= ${fmtNum(highCut)} vs <= ${fmtNum(lowCut)}`,
          effectKind: 'rate-difference',
          effect: test.riskDifference,
          effectDisplay: `${fmtSigned(test.riskDifference * 100)} percentage points`,
          ci: test.riskDifferenceCI,
          n: test.nExposed + test.nUnexposed,
          p: test.p,
          testName:
            test.method === 'fisher'
              ? "Fisher's exact test (tertile split)"
              : 'Chi-square (tertile split)',
          evidence: [
            { label: `High ${cond.event.name}`, value: fmtPct(test.rateExposed), n: test.nExposed },
            {
              label: `Low ${cond.event.name}`,
              value: fmtPct(test.rateUnexposed),
              n: test.nUnexposed,
            },
          ],
          events: [cond.event, targ.event],
        });
      }
    }
  }

  return out;
}

/** Tag-level effects for free-text events entered as comma-separated values. */
function tagFindings(panel: Panel): RawFinding[] {
  const out: RawFinding[] = [];

  for (const cond of panel.series) {
    if (cond.event.type !== 'string') continue;

    for (const tag of cond.categories.slice(0, 8)) {
      for (const targ of panel.series) {
        if (targ.event.id === cond.event.id || targ.event.type !== 'number') continue;

        const withTag: number[] = [];
        const without: number[] = [];
        const tagDays: number[] = [];
        const otherDays: number[] = [];
        for (let i = 0; i < targ.values.length; i++) {
          const present = hasTag(cond, i, tag);
          if (present === null || !targ.observed[i]) continue;
          const tv = targ.values[i];
          if (tv === null) continue;
          (present ? withTag : without).push(tv);
          (present ? tagDays : otherDays).push(i);
        }
        if (withTag.length < MIN_GROUP || without.length < MIN_GROUP) continue;
        const t = meanDifferenceTest(withTag, without);
        if (!t) continue;

        out.push({
          id: `tag:${cond.event.id}:${tag}->${targ.event.id}`,
          family: 'co-occurrence',
          statement: `When ${cond.event.name} is "${tag}", ${targ.event.name} is ${fmtNum(Math.abs(t.diff))}${unitSuffix(targ.event)} ${t.diff > 0 ? 'higher' : 'lower'}`,
          comparison: `${cond.event.name} = "${tag}" vs anything else`,
          effectKind: 'mean-difference',
          effect: t.diff,
          effectDisplay: `${fmtSigned(t.diff)}${unitSuffix(targ.event)}`,
          ci: t.diffCI,
          n: t.nA + t.nB,
          p: t.p,
          testName: describeTest(t),
          evidence: [
            { label: `"${tag}" days`, value: fmtNum(t.meanA) + unitSuffix(targ.event), n: t.nA },
            { label: 'Other days', value: fmtNum(t.meanB) + unitSuffix(targ.event), n: t.nB },
            ...ciEvidence(t.diffCI),
          ],
          events: [cond.event, targ.event],
          days: tagDays,
          vsDays: otherDays,
        });
      }
    }
  }

  return out;
}

/** Long-run drift and weekly rhythm. */
function trendAndRhythmFindings(panel: Panel): RawFinding[] {
  const out: RawFinding[] = [];

  for (const s of panel.series) {
    if (s.event.type === 'string') continue;

    const vals: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i < s.values.length; i++) {
      if (s.observed[i] && s.values[i] !== null) {
        vals.push(s.values[i] as number);
        idx.push(i);
      }
    }
    if (vals.length < 20) continue;

    const mk = mannKendallTrend(vals);
    if (mk) {
      const firstHalf = mean(vals.slice(0, Math.floor(vals.length / 2)));
      const secondHalf = mean(vals.slice(Math.floor(vals.length / 2)));
      const isBool = s.event.type === 'boolean';
      out.push({
        id: `trend:${s.event.id}`,
        family: 'trend',
        statement: `${s.event.name} is trending ${mk.tau > 0 ? 'up' : 'down'} over time: ${isBool ? fmtPct(firstHalf) : fmtNum(firstHalf)} early on versus ${isBool ? fmtPct(secondHalf) : fmtNum(secondHalf)} recently`,
        comparison: 'first half vs second half of your history',
        effectKind: 'slope',
        effect: mk.tau,
        effectDisplay: `Kendall tau = ${mk.tau.toFixed(2)}`,
        ci: null,
        n: mk.n,
        p: mk.p,
        testName: `Mann-Kendall trend test (n=${mk.n})`,
        evidence: [
          {
            label: 'Earlier half',
            value: isBool ? fmtPct(firstHalf) : fmtNum(firstHalf) + unitSuffix(s.event),
          },
          {
            label: 'Recent half',
            value: isBool ? fmtPct(secondHalf) : fmtNum(secondHalf) + unitSuffix(s.event),
          },
          { label: 'Monotone trend strength', value: mk.tau.toFixed(3) },
        ],
        events: [s.event],
      });
    }

    // Weekly rhythm: a lag-7 autocorrelation that lag-1 does not explain.
    const ac7 = autocorrelation(vals, 7);
    const ac1 = autocorrelation(vals, 1);
    if (ac7 !== null && Math.abs(ac7) > 0.15 && vals.length >= 28) {
      // Approximate significance under the white-noise null: se ~ 1/sqrt(n).
      const z = ac7 * Math.sqrt(vals.length);
      const p = 2 * (1 - 0.5 * (1 + erfApprox(Math.abs(z) / Math.SQRT2)));
      out.push({
        id: `rhythm:${s.event.id}`,
        family: 'rhythm',
        statement: `${s.event.name} repeats on a weekly cycle. What you do today resembles the same weekday last week`,
        comparison: 'lag-7 autocorrelation vs no correlation',
        effectKind: 'correlation',
        effect: ac7,
        effectDisplay: `7-day autocorrelation = ${ac7.toFixed(2)}`,
        ci: null,
        n: vals.length,
        p: Math.max(1e-12, Math.min(1, p)),
        testName: `Lag-7 autocorrelation (n=${vals.length})`,
        evidence: [
          { label: 'Same weekday last week', value: ac7.toFixed(3) },
          { label: 'Yesterday (for comparison)', value: ac1 === null ? '-' : ac1.toFixed(3) },
        ],
        events: [s.event],
      });
    }
  }

  return out;
}

/** Day-of-month and month-of-year effects. */
function calendarFindings(panel: Panel): RawFinding[] {
  const out: RawFinding[] = [];

  for (const s of panel.series) {
    if (s.event.type === 'string') continue;

    const vals: number[] = [];
    const dom: number[] = [];
    const monthGroups = new Map<number, number[]>();
    for (let i = 0; i < s.values.length; i++) {
      if (!s.observed[i] || s.values[i] === null) continue;
      const d = parseISO(panel.dates[i]);
      vals.push(s.values[i] as number);
      dom.push(getDate(d));
      const m = getMonth(d);
      if (!monthGroups.has(m)) monthGroups.set(m, []);
      monthGroups.get(m)!.push(s.values[i] as number);
    }
    if (vals.length < MIN_PAIRS * 2) continue;

    // Day-of-month drift (e.g. payday or month-end effects).
    const sp = spearman(dom, vals);
    if (sp && Math.abs(sp.r) > 0.1) {
      out.push({
        id: `dom:${s.event.id}`,
        family: 'calendar',
        statement: `${s.event.name} drifts ${sp.r > 0 ? 'up' : 'down'} as the month progresses`,
        comparison: 'day of month vs value',
        effectKind: 'correlation',
        effect: sp.r,
        effectDisplay: `r = ${sp.r.toFixed(2)}`,
        ci: sp.ci,
        n: sp.n,
        p: sp.p,
        testName: `Spearman correlation with day of month (n=${sp.n})`,
        evidence: [
          {
            label: 'First third of month',
            value: fmtNum(mean(vals.filter((_, i) => dom[i] <= 10))),
          },
          {
            label: 'Middle third',
            value: fmtNum(mean(vals.filter((_, i) => dom[i] > 10 && dom[i] <= 20))),
          },
          { label: 'Last third', value: fmtNum(mean(vals.filter((_, i) => dom[i] > 20))) },
        ],
        events: [s.event],
      });
    }

    // Month-of-year differences, and only with enough of the year recorded.
    // Three calendar months of data can always be split into three "months",
    // but the split describes the trend, not a season.
    const monthList = [...monthGroups.entries()]
      .filter(([, v]) => v.length >= MIN_GROUP)
      .map(([m, v]) => ({ label: MONTH_NAMES[m], values: v }));
    if (monthList.length >= 3 && panel.dates.length >= 180) {
      const anova = oneWayAnova(monthList);
      if (anova) {
        const sorted = [...anova.groupMeans].sort((a, b) => b.mean - a.mean);
        const isBool = s.event.type === 'boolean';
        out.push({
          id: `month:${s.event.id}`,
          family: 'calendar',
          statement: `${s.event.name} varies by month: highest in ${sorted[0].label}, lowest in ${sorted[sorted.length - 1].label}`,
          comparison: `${sorted[0].label} vs ${sorted[sorted.length - 1].label}`,
          effectKind: 'variance-explained',
          effect: anova.etaSquared,
          effectDisplay: `${fmtPct(anova.etaSquared)} of the variation explained`,
          ci: null,
          n: vals.length,
          p: anova.p,
          testName: `One-way ANOVA across ${monthList.length} months (F(${anova.df1},${anova.df2})=${anova.f.toFixed(2)})`,
          evidence: anova.groupMeans.map((g) => ({
            label: g.label.slice(0, 3),
            value: isBool ? fmtPct(g.mean) : fmtNum(g.mean) + unitSuffix(s.event),
            n: g.n,
          })),
          events: [s.event],
        });
      }
    }
  }

  return out;
}

/** Weekend versus weekday, stated directly rather than buried in an ANOVA. */
function weekendContrastFindings(panel: Panel): RawFinding[] {
  const out: RawFinding[] = [];

  for (const s of panel.series) {
    if (s.event.type === 'string') continue;
    const weekend: number[] = [];
    const weekday: number[] = [];
    const weekendDays: number[] = [];
    const weekdayDays: number[] = [];
    for (let i = 0; i < s.values.length; i++) {
      if (!s.observed[i] || s.values[i] === null) continue;
      const isWeekend = panel.dayOfWeek[i] === 0 || panel.dayOfWeek[i] === 6;
      (isWeekend ? weekend : weekday).push(s.values[i] as number);
      (isWeekend ? weekendDays : weekdayDays).push(i);
    }
    if (weekend.length < MIN_GROUP || weekday.length < MIN_GROUP) continue;
    const t = meanDifferenceTest(weekend, weekday);
    if (!t) continue;

    const isBool = s.event.type === 'boolean';
    out.push({
      id: `weekend:${s.event.id}`,
      family: 'weekday',
      statement: isBool
        ? `You're ${t.diff > 0 ? 'more' : 'less'} likely to record ${s.event.name} at weekends: ${fmtPct(t.meanA)} of Saturdays and Sundays against ${fmtPct(t.meanB)} of weekdays`
        : `${s.event.name} is ${fmtNum(Math.abs(t.diff))}${unitSuffix(s.event)} ${t.diff > 0 ? 'higher' : 'lower'} at weekends`,
      comparison: `weekends (n=${t.nA}) vs weekdays (n=${t.nB})`,
      effectKind: isBool ? 'rate-difference' : 'mean-difference',
      effect: t.diff,
      effectDisplay: isBool
        ? `${fmtSigned(t.diff * 100)} percentage points`
        : `${fmtSigned(t.diff)}${unitSuffix(s.event)}`,
      ci: t.diffCI,
      n: t.nA + t.nB,
      p: t.p,
      testName: describeTest(t),
      evidence: [
        {
          label: 'Weekends',
          value: isBool ? fmtPct(t.meanA) : fmtNum(t.meanA) + unitSuffix(s.event),
          n: t.nA,
        },
        {
          label: 'Weekdays',
          value: isBool ? fmtPct(t.meanB) : fmtNum(t.meanB) + unitSuffix(s.event),
          n: t.nB,
        },
        ...ciEvidence(t.diffCI),
      ],
      events: [s.event],
      days: weekendDays,
      vsDays: weekdayDays,
    });
  }
  return out;
}

/**
 * Named windows within the month.
 *
 * "Drifts up as the month progresses" is a correlation coefficient wearing a
 * sentence. People live in named parts of the month: the end of it, when pay
 * lands and bills clear, and the stretch before it when money is thin. Those
 * are the windows tested here, each against the rest of the month, because that
 * is the comparison a person would actually make.
 */
const MONTH_WINDOWS: { key: string; label: string; test: (dom: number) => boolean }[] = [
  { key: 'month-end', label: 'at the end of the month (26th to 31st)', test: (d) => d >= 26 },
  { key: 'month-start', label: 'at the start of the month (1st to 5th)', test: (d) => d <= 5 },
  { key: 'mid-month', label: 'mid-month (11th to 20th)', test: (d) => d >= 11 && d <= 20 },
  {
    key: 'pre-payday',
    label: 'in the week before month end (20th to 25th)',
    test: (d) => d >= 20 && d <= 25,
  },
];

function monthWindowFindings(panel: Panel): RawFinding[] {
  const out: RawFinding[] = [];

  for (const s of panel.series) {
    if (s.event.type === 'string') continue;
    const isBool = s.event.type === 'boolean';

    for (const w of MONTH_WINDOWS) {
      const inside: number[] = [];
      const outside: number[] = [];
      const inVals: number[] = [];
      const outVals: number[] = [];

      for (let i = 0; i < s.values.length; i++) {
        if (!s.observed[i] || s.values[i] === null) continue;
        const dom = getDate(parseISO(panel.dates[i]));
        if (w.test(dom)) {
          inside.push(i);
          inVals.push(s.values[i] as number);
        } else {
          outside.push(i);
          outVals.push(s.values[i] as number);
        }
      }
      if (inVals.length < MIN_GROUP || outVals.length < MIN_GROUP) continue;

      const t = meanDifferenceTest(inVals, outVals);
      if (!t) continue;

      out.push({
        id: `month:${w.key}:${s.event.id}`,
        family: 'calendar',
        statement: isBool
          ? `${s.event.name} is ${t.diff > 0 ? 'more' : 'less'} likely ${w.label}: ${fmtPct(t.meanA)} of those days against ${fmtPct(t.meanB)} of the rest`
          : `${s.event.name} is ${fmtNum(Math.abs(t.diff))}${unitSuffix(s.event)} ${t.diff > 0 ? 'higher' : 'lower'} ${w.label}`,
        comparison: `${w.label} (n=${t.nA}) against the rest of the month (n=${t.nB})`,
        effectKind: isBool ? 'rate-difference' : 'mean-difference',
        effect: t.diff,
        effectDisplay: isBool
          ? `${fmtSigned(t.diff * 100)} percentage points`
          : `${fmtSigned(t.diff)}${unitSuffix(s.event)}`,
        ci: t.diffCI,
        n: t.nA + t.nB,
        p: t.p,
        testName: describeTest(t),
        evidence: [
          {
            label: capitalise(w.label),
            value: isBool ? fmtPct(t.meanA) : fmtNum(t.meanA) + unitSuffix(s.event),
            n: t.nA,
          },
          {
            label: 'Rest of the month',
            value: isBool ? fmtPct(t.meanB) : fmtNum(t.meanB) + unitSuffix(s.event),
            n: t.nB,
          },
          ...ciEvidence(t.diffCI),
        ],
        events: [s.event],
        days: inside,
        vsDays: outside,
      });
    }
  }

  return out;
}

/** Is one particular weekday distinctly better or worse than the rest? */
function singleWeekdayFindings(panel: Panel): RawFinding[] {
  const out: RawFinding[] = [];

  for (const s of panel.series) {
    if (s.event.type === 'string') continue;
    const isBool = s.event.type === 'boolean';

    for (let d = 0; d < 7; d++) {
      const inside: number[] = [];
      const outside: number[] = [];
      const inVals: number[] = [];
      const outVals: number[] = [];
      for (let i = 0; i < s.values.length; i++) {
        if (!s.observed[i] || s.values[i] === null) continue;
        if (panel.dayOfWeek[i] === d) {
          inside.push(i);
          inVals.push(s.values[i] as number);
        } else {
          outside.push(i);
          outVals.push(s.values[i] as number);
        }
      }
      if (inVals.length < MIN_GROUP + 1 || outVals.length < MIN_GROUP) continue;

      const t = meanDifferenceTest(inVals, outVals);
      if (!t) continue;

      out.push({
        id: `oneday:${d}:${s.event.id}`,
        family: 'weekday',
        statement: isBool
          ? `You record ${s.event.name} on ${fmtPct(t.meanA)} of ${DAY_NAMES[d]}s, against ${fmtPct(t.meanB)} of other days`
          : `${s.event.name} is ${t.diff > 0 ? 'higher' : 'lower'} on ${DAY_NAMES[d]}s: ${fmtNum(t.meanA)}${unitSuffix(s.event)} against ${fmtNum(t.meanB)}${unitSuffix(s.event)} on other days`,
        comparison: `${DAY_NAMES[d]}s (n=${t.nA}) against every other day (n=${t.nB})`,
        effectKind: isBool ? 'rate-difference' : 'mean-difference',
        effect: t.diff,
        effectDisplay: isBool
          ? `${fmtSigned(t.diff * 100)} percentage points`
          : `${fmtSigned(t.diff)}${unitSuffix(s.event)}`,
        ci: t.diffCI,
        n: t.nA + t.nB,
        p: t.p,
        testName: describeTest(t),
        evidence: [
          {
            label: `${DAY_NAMES[d]}s`,
            value: isBool ? fmtPct(t.meanA) : fmtNum(t.meanA) + unitSuffix(s.event),
            n: t.nA,
          },
          {
            label: 'Other days',
            value: isBool ? fmtPct(t.meanB) : fmtNum(t.meanB) + unitSuffix(s.event),
            n: t.nB,
          },
          ...ciEvidence(t.diffCI),
        ],
        events: [s.event],
        days: inside,
        vsDays: outside,
      });
    }
  }

  return out;
}

/** Does a text event's value associate with a yes/no event? */
function categoricalAssociationFindings(panel: Panel): RawFinding[] {
  const out: RawFinding[] = [];

  for (const cond of panel.series) {
    if (cond.event.type !== 'string') continue;
    for (const tag of cond.categories.slice(0, 10)) {
      for (const targ of panel.series) {
        if (targ.event.id === cond.event.id || targ.event.type !== 'boolean') continue;

        let tt = 0,
          tf = 0,
          ft = 0,
          ff = 0;
        for (let i = 0; i < targ.values.length; i++) {
          const present = hasTag(cond, i, tag);
          if (present === null || !targ.observed[i]) continue;
          const tv = targ.values[i];
          if (tv === null) continue;
          if (present) {
            if (tv > 0.5) tt++;
            else tf++;
          } else {
            if (tv > 0.5) ft++;
            else ff++;
          }
        }
        const test = proportionTest(tt, tf, ft, ff);
        if (!test || test.nExposed < MIN_GROUP || test.nUnexposed < MIN_GROUP) continue;

        out.push({
          id: `cat:${cond.event.id}:${tag}->${targ.event.id}`,
          family: 'co-occurrence',
          statement: `When ${cond.event.name} is "${tag}", ${targ.event.name} happens ${fmtPct(test.rateExposed)} of the time, against ${fmtPct(test.rateUnexposed)} otherwise`,
          comparison: `${cond.event.name} = "${tag}" vs anything else`,
          effectKind: 'rate-difference',
          effect: test.riskDifference,
          effectDisplay: `${fmtSigned(test.riskDifference * 100)} percentage points`,
          ci: test.riskDifferenceCI,
          n: test.nExposed + test.nUnexposed,
          p: test.p,
          testName: test.method === 'fisher' ? "Fisher's exact test" : 'Chi-square test',
          evidence: [
            { label: `"${tag}" days`, value: fmtPct(test.rateExposed), n: test.nExposed },
            { label: 'Other days', value: fmtPct(test.rateUnexposed), n: test.nUnexposed },
          ],
          events: [cond.event, targ.event],
        });
      }
    }
  }
  return out;
}

/** Does an event predict itself? Streaks, rebounds and day-to-day inertia. */
function persistenceFindings(panel: Panel): RawFinding[] {
  const out: RawFinding[] = [];

  for (const s of panel.series) {
    if (s.event.type === 'string') continue;

    if (s.event.type === 'boolean') {
      let tt = 0,
        tf = 0,
        ft = 0,
        ff = 0;
      for (let i = 1; i < s.values.length; i++) {
        if (!s.observed[i - 1] || !s.observed[i]) continue;
        const prev = s.values[i - 1];
        const cur = s.values[i];
        if (prev === null || cur === null) continue;
        if (prev > 0.5) {
          if (cur > 0.5) tt++;
          else tf++;
        } else {
          if (cur > 0.5) ft++;
          else ff++;
        }
      }
      const test = proportionTest(tt, tf, ft, ff);
      if (!test || test.nExposed < MIN_GROUP || test.nUnexposed < MIN_GROUP) continue;

      const sticky = test.riskDifference > 0;
      out.push({
        id: `persist:${s.event.id}`,
        family: 'leading-indicator',
        statement: sticky
          ? `${s.event.name} tends to continue: after a day you did it, you do it again ${fmtPct(test.rateExposed)} of the time, against ${fmtPct(test.rateUnexposed)} after a day you didn't`
          : `${s.event.name} tends to alternate: after a day you did it, you do it again only ${fmtPct(test.rateExposed)} of the time, against ${fmtPct(test.rateUnexposed)} after a day you didn't`,
        comparison: 'day after a yes vs day after a no',
        effectKind: 'rate-difference',
        effect: test.riskDifference,
        effectDisplay: `${fmtSigned(test.riskDifference * 100)} percentage points`,
        ci: test.riskDifferenceCI,
        n: test.nExposed + test.nUnexposed,
        p: test.p,
        testName:
          test.method === 'fisher'
            ? "Fisher's exact test on consecutive days"
            : 'Chi-square on consecutive days',
        evidence: [
          { label: 'After a yes', value: fmtPct(test.rateExposed), n: test.nExposed },
          { label: 'After a no', value: fmtPct(test.rateUnexposed), n: test.nUnexposed },
        ],
        events: [s.event],
      });
      continue;
    }

    // Numeric: correlate each day against the day before it.
    const today: number[] = [];
    const yesterday: number[] = [];
    for (let i = 1; i < s.values.length; i++) {
      if (!s.observed[i - 1] || !s.observed[i]) continue;
      const prev = s.values[i - 1];
      const cur = s.values[i];
      if (prev === null || cur === null) continue;
      yesterday.push(prev);
      today.push(cur);
    }
    if (today.length < MIN_PAIRS) continue;
    const sp = spearman(yesterday, today);
    if (!sp || Math.abs(sp.r) < 0.1) continue;

    out.push({
      id: `persist:${s.event.id}`,
      family: 'leading-indicator',
      statement:
        sp.r > 0
          ? `${s.event.name} carries over: a high day tends to be followed by another high day`
          : `${s.event.name} rebounds: a high day tends to be followed by a low one`,
      comparison: 'each day against the day before',
      effectKind: 'correlation',
      effect: sp.r,
      effectDisplay: `r = ${sp.r.toFixed(2)}`,
      ci: sp.ci,
      n: sp.n,
      p: sp.p,
      testName: `Spearman correlation with the previous day (n=${sp.n})`,
      evidence: [
        { label: 'Day-to-day correlation', value: sp.r.toFixed(2), n: sp.n },
        { label: '95% CI', value: `${sp.ci.lo.toFixed(2)} to ${sp.ci.hi.toFixed(2)}` },
      ],
      events: [s.event],
    });
  }
  return out;
}

/** What is different about your best and worst days for a given event? */
function extremeDayFindings(panel: Panel): RawFinding[] {
  const out: RawFinding[] = [];

  for (const anchorSeries of panel.series) {
    if (anchorSeries.event.type !== 'number') continue;

    const observed: { i: number; v: number }[] = [];
    for (let i = 0; i < anchorSeries.values.length; i++) {
      if (anchorSeries.observed[i] && anchorSeries.values[i] !== null) {
        observed.push({ i, v: anchorSeries.values[i] as number });
      }
    }
    if (observed.length < MIN_GROUP * 2) continue;

    const sorted = [...observed].sort((a, b) => b.v - a.v);
    const take = Math.max(MIN_GROUP, Math.floor(sorted.length / 4));
    const best = new Set(sorted.slice(0, take).map((d) => d.i));
    const worst = new Set(sorted.slice(-take).map((d) => d.i));
    if (best.size < MIN_GROUP || worst.size < MIN_GROUP) continue;

    for (const other of panel.series) {
      if (other.event.id === anchorSeries.event.id || other.event.type !== 'boolean') continue;

      let b1 = 0,
        b0 = 0,
        w1 = 0,
        w0 = 0;
      for (let i = 0; i < other.values.length; i++) {
        if (!other.observed[i] || other.values[i] === null) continue;
        const on = (other.values[i] as number) > 0.5;
        if (best.has(i)) {
          if (on) b1++;
          else b0++;
        } else if (worst.has(i)) {
          if (on) w1++;
          else w0++;
        }
      }
      const test = proportionTest(b1, b0, w1, w0);
      if (!test || test.nExposed < MIN_GROUP || test.nUnexposed < MIN_GROUP) continue;

      out.push({
        id: `extreme:${anchorSeries.event.id}->${other.event.id}`,
        family: 'dose-response',
        statement: `On your best ${anchorSeries.event.name} days you record ${other.event.name} ${fmtPct(test.rateExposed)} of the time, against ${fmtPct(test.rateUnexposed)} on your worst`,
        comparison: `top quarter vs bottom quarter of ${anchorSeries.event.name}`,
        effectKind: 'rate-difference',
        effect: test.riskDifference,
        effectDisplay: `${fmtSigned(test.riskDifference * 100)} percentage points`,
        ci: test.riskDifferenceCI,
        n: test.nExposed + test.nUnexposed,
        p: test.p,
        testName:
          test.method === 'fisher'
            ? "Fisher's exact test on best vs worst days"
            : 'Chi-square on best vs worst days',
        evidence: [
          {
            label: `Best ${anchorSeries.event.name} days`,
            value: fmtPct(test.rateExposed),
            n: test.nExposed,
          },
          {
            label: `Worst ${anchorSeries.event.name} days`,
            value: fmtPct(test.rateUnexposed),
            n: test.nUnexposed,
          },
        ],
        events: [anchorSeries.event, other.event],
      });
    }
  }
  return out;
}

/**
 * Describe how one set of days differs from another, in plain clauses.
 *
 * Used to answer the obvious follow-up to any grouped finding: "yes, but what
 * was different about those days?". Only differences large enough to be worth
 * a sentence are returned, ranked by how far apart the two groups are relative
 * to the spread of the data.
 */
function describeDays(
  panel: Panel,
  days: number[],
  vsDays: number[],
  excludeIds: number[],
  limit = 3
): FindingContext[] {
  if (days.length < 2 || vsDays.length < 2) return [];
  const out: { ctx: FindingContext; strength: number }[] = [];

  for (const s of panel.series) {
    if (excludeIds.includes(s.event.id)) continue;

    if (s.event.type === 'string') {
      // For text, report the value that dominates the group when it clearly does.
      const tally = (idx: number[]) => {
        const freq = new Map<string, number>();
        let total = 0;
        for (const i of idx) {
          const raw = s.observed[i] ? s.rawValues[i] : null;
          if (!raw) continue;
          for (const part of raw.split(',')) {
            const tag = part.trim().toLowerCase();
            if (!tag) continue;
            freq.set(tag, (freq.get(tag) ?? 0) + 1);
            total++;
          }
        }
        return { freq, total };
      };
      const a = tally(days);
      const b = tally(vsDays);
      if (a.total < 2 || b.total < 2) continue;

      let bestTag = '';
      let bestGap = 0;
      for (const [tag, count] of a.freq) {
        const rateA = count / a.total;
        const rateB = (b.freq.get(tag) ?? 0) / b.total;
        if (Math.abs(rateA - rateB) > Math.abs(bestGap)) {
          bestGap = rateA - rateB;
          bestTag = tag;
        }
      }
      if (!bestTag || Math.abs(bestGap) < 0.25) continue;
      const rateA = (a.freq.get(bestTag) ?? 0) / a.total;
      out.push({
        strength: Math.abs(bestGap),
        ctx: {
          eventId: s.event.id,
          color: s.event.color,
          text:
            rateA >= 0.9
              ? `${s.event.name} was always "${bestTag}"`
              : bestGap > 0
                ? `${s.event.name} was usually "${bestTag}" (${fmtPct(rateA)} of those days)`
                : `${s.event.name} was rarely "${bestTag}" (${fmtPct(rateA)} versus ${fmtPct((b.freq.get(bestTag) ?? 0) / b.total)})`,
        },
      });
      continue;
    }

    const valuesIn = (idx: number[]) => {
      const v: number[] = [];
      for (const i of idx) {
        if (s.observed[i] && s.values[i] !== null) v.push(s.values[i] as number);
      }
      return v;
    };
    const a = valuesIn(days);
    const b = valuesIn(vsDays);
    if (a.length < 2 || b.length < 2) continue;

    const mA = mean(a);
    const mB = mean(b);
    const diff = mA - mB;
    const spread = Math.sqrt((variance(a) + variance(b)) / 2);
    const strength = spread > 1e-9 ? Math.abs(diff) / spread : Math.abs(diff) > 1e-9 ? 3 : 0;
    if (strength < 0.45) continue;

    const isBool = s.event.type === 'boolean';
    let text: string;
    if (isBool) {
      if (mA <= 0.02) text = `${s.event.name} never happened`;
      else if (mA >= 0.98) text = `${s.event.name} happened every time`;
      else
        text = `${s.event.name} ${diff > 0 ? 'was more common' : 'was less common'} (${fmtPct(mA)} versus ${fmtPct(mB)})`;
    } else {
      text = `${s.event.name} was ${fmtNum(Math.abs(diff))}${unitSuffix(s.event)} ${diff > 0 ? 'higher' : 'lower'}`;
    }

    out.push({ strength, ctx: { eventId: s.event.id, color: s.event.color, text } });
  }

  return out
    .sort((x, y) => y.strength - x.strength)
    .slice(0, limit)
    .map((x) => x.ctx);
}

/** Abramowitz-Stegun erf, local to avoid a circular import. */
function erfApprox(x: number): number {
  const t = 1 / (1 + 0.5 * Math.abs(x));
  const y =
    t *
    Math.exp(
      -x * x -
        1.26551223 +
        t *
          (1.00002368 +
            t *
              (0.37409196 +
                t *
                  (0.09678418 +
                    t *
                      (-0.18628806 +
                        t *
                          (0.27886807 +
                            t *
                              (-1.13520398 +
                                t * (1.48851587 + t * (-0.82215223 + t * 0.17087277))))))))
    );
  return x >= 0 ? 1 - y : y - 1;
}

// ---------------------------------------------------------------------------
// Public entry point
// ---------------------------------------------------------------------------

export interface MiningResult {
  /** Everything worth showing, best evidence first. */
  findings: Finding[];
  confirmed: Finding[];
  emerging: Finding[];
  early: Finding[];
  /** How many hypotheses were examined in total. */
  hypothesesTested: number;
  /** FDR threshold used to award the 'confirmed' tier. */
  fdrThreshold: number;
  /** Examined but too weak or too flat to be worth a row. */
  discarded: number;
  /** Days of history the mining drew on. */
  daysOfData: number;
}

/** Magnitude on a comparable 0-1 scale, for ordering across families. */
function magnitudeOf(f: RawFinding): number {
  switch (f.effectKind) {
    case 'correlation':
    case 'variance-explained':
    case 'slope':
      return Math.min(1, Math.abs(f.effect));
    case 'rate-difference':
      return Math.min(1, Math.abs(f.effect));
    case 'mean-difference': {
      // Normalise by the spread implied by the confidence interval so that a
      // difference is judged against its own uncertainty, not raw units.
      if (!f.ci) return 0.3;
      const halfWidth = Math.abs(f.ci.hi - f.ci.lo) / 2;
      if (halfWidth < 1e-9) return 1;
      return Math.min(1, Math.abs(f.effect) / (Math.abs(f.effect) + halfWidth));
    }
    default:
      return 0.3;
  }
}

/**
 * Run every family, apply FDR correction across the whole batch, and return
 * only findings that survive. `fdrThreshold` is the expected proportion of
 * reported findings that are false positives.
 */
/** Every day with any record on it that is not in the given set. */
function allOtherDays(panel: Panel, days: number[]): number[] {
  const inSet = new Set(days);
  const out: number[] = [];
  for (let i = 0; i < panel.dates.length; i++) {
    if (!inSet.has(i) && panel.activeDays[i]) out.push(i);
  }
  return out;
}

export function minePatterns(panel: Panel, fdrThreshold = 0.1): MiningResult {
  const raw: RawFinding[] = [
    ...weekdayFindings(panel),
    ...weekendContrastFindings(panel),
    ...singleWeekdayFindings(panel),
    ...monthWindowFindings(panel),
    ...coOccurrenceFindings(panel),
    ...leadingIndicatorFindings(panel),
    ...doseResponseFindings(panel),
    ...tagFindings(panel),
    ...categoricalAssociationFindings(panel),
    ...persistenceFindings(panel),
    ...extremeDayFindings(panel),
    ...trendAndRhythmFindings(panel),
    ...calendarFindings(panel),
  ].filter((f) => Number.isFinite(f.p));

  const qValues = benjaminiHochberg(raw.map((f) => f.p));

  /**
   * Formats an interval in whatever units its effect is reported in.
   * Centralised because a rate difference is displayed in percentage points
   * while the interval is computed in proportions, and printing one next to
   * the other is how a correct number ends up looking wrong.
   */
  const formatCI = (f: RawFinding): string | null => {
    const ci = f.ci;
    if (!ci || !Number.isFinite(ci.lo) || !Number.isFinite(ci.hi)) return null;
    if (f.effectKind === 'rate-difference') {
      return `${(ci.lo * 100).toFixed(0)} to ${(ci.hi * 100).toFixed(0)} pts`;
    }
    const unit = f.effectDisplay.replace(/^[+-]?[\d.]+\s*/, '').trim();
    const body = `${ci.lo.toFixed(2)} to ${ci.hi.toFixed(2)}`;
    return unit && f.effectKind === 'mean-difference' ? `${body} ${unit}` : body;
  };

  const tiered: Finding[] = raw.map((f, i) => {
    const q = qValues[i];
    const magnitude = magnitudeOf(f);
    const minGroupSize = f.evidence.reduce<number>(
      (lo, e) => (e.n !== undefined && e.n < lo ? e.n : lo),
      Number.POSITIVE_INFINITY
    );
    const smallest = Number.isFinite(minGroupSize) ? minGroupSize : f.n;

    // Tiering is about how much the evidence can bear, not about hiding.
    const CONFIRM_MIN_TOTAL = 12;
    const CONFIRM_MIN_GROUP = 4;
    const tier: EvidenceTier =
      q <= fdrThreshold && f.n >= CONFIRM_MIN_TOTAL && smallest >= CONFIRM_MIN_GROUP
        ? 'confirmed'
        : f.p <= 0.05
          ? 'emerging'
          : 'early';

    const context = f.days
      ? describeDays(
          panel,
          f.days,
          f.vsDays ?? allOtherDays(panel, f.days),
          f.events.map((e) => e.id)
        )
      : [];

    return { ...f, q, magnitude, tier, minGroupSize: smallest, ciDisplay: formatCI(f), context };
  });

  // The only things dropped are ones with nothing to say: an effect of
  // essentially zero, or a group so thin the comparison is one day against
  // one day. Everything else is shown with its tier attached.
  const worthShowing = tiered.filter(
    (f) => Math.abs(f.effect) > 1e-9 && f.minGroupSize >= MIN_GROUP && f.p < 0.6
  );

  const rank = (f: Finding) =>
    (f.tier === 'confirmed' ? 2 : f.tier === 'emerging' ? 1 : 0) * 1000 + f.magnitude;

  /**
   * Which phrasing of a fact to keep when several say the same thing.
   *
   * "On days with Exercised, Mood is 2.0 higher" and "on your best Mood days
   * you exercised 94% of the time" are one fact. The first is the one worth
   * keeping: it names the comparison directly and carries the effect in the
   * target's own units. De-duplication therefore walks the clearest families
   * first, and only the display order is by size.
   */
  const CLARITY: Record<FindingFamily, number> = {
    'co-occurrence': 0,
    weekday: 1,
    calendar: 2,
    'leading-indicator': 3,
    'dose-response': 4,
    rhythm: 5,
    trend: 6,
  };

  const ranked = [...worthShowing].sort(
    (a, b) => CLARITY[a.family] - CLARITY[b.family] || rank(b) - rank(a)
  );

  /**
   * Drop findings that restate a stronger one.
   *
   * "Mood is higher on Saturdays", "Mood is higher at weekends" and "Mood is
   * higher on Sundays" are the same fact told three ways. Keeping all of them
   * pads the list and makes the signal harder to find, so a finding is dropped
   * when it concerns the same events, points the same way, and rests on
   * largely the same days as one already kept.
   */
  const kept: Finding[] = [];
  const keptDays: (Set<number> | null)[] = [];
  for (const f of ranked) {
    const sig =
      f.events
        .map((e) => e.id)
        .sort()
        .join(',') + (f.effect >= 0 ? '+' : '-');
    const days = f.days ? new Set(f.days) : null;
    let redundant = false;
    for (let i = 0; i < kept.length && !redundant; i++) {
      const g = kept[i];
      const gSig =
        g.events
          .map((e) => e.id)
          .sort()
          .join(',') + (g.effect >= 0 ? '+' : '-');
      if (gSig !== sig) continue;
      const gDays = keptDays[i];
      if (!days || !gDays) {
        redundant = true;
        break;
      }
      let overlap = 0;
      for (const d of days) if (gDays.has(d)) overlap++;
      const union = days.size + gDays.size - overlap;
      if (union > 0 && overlap / union > 0.55) redundant = true;
    }
    if (!redundant) {
      kept.push(f);
      keptDays.push(days);
    }
  }

  const findings = kept.sort((a, b) => rank(b) - rank(a));

  return {
    findings,
    confirmed: findings.filter((f) => f.tier === 'confirmed'),
    emerging: findings.filter((f) => f.tier === 'emerging'),
    early: findings.filter((f) => f.tier === 'early'),
    hypothesesTested: raw.length,
    fdrThreshold,
    discarded: raw.length - findings.length,
    daysOfData: panel.activeDayCount,
  };
}

/**
 * Feature construction.
 *
 * Every feature carries the sentence used to explain it, so an attribution
 * never degrades into a variable name. Features also declare whether they are
 * strictly historical: a feature that reads another event's *same-day* value
 * is legitimate for "what will today look like" but is unavailable when
 * forecasting tomorrow, and mixing the two is how a model ends up reporting
 * accuracy it cannot reproduce in practice.
 */
import { parseISO, getDate, getMonth, getDay } from 'date-fns';
import type { Panel, EventSeries } from './dataset';

export const DAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];
export const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export type FeatureGroup = 'calendar' | 'rhythm' | 'history' | 'momentum' | 'cross-event' | 'trend';

/**
 * 'historical' features use only data from strictly before the predicted day,
 * so they work for both nowcasting and forecasting.
 * 'same-day' features read other events recorded on the predicted day itself.
 */
export type FeatureAvailability = 'historical' | 'same-day';

export interface FeatureSpec {
  key: string;
  /** Human sentence fragment, e.g. "it's a Monday". */
  label: string;
  /** Longer explanation of what the number means. */
  description: string;
  group: FeatureGroup;
  availability: FeatureAvailability;
  /** Event this feature is derived from, when applicable. */
  sourceEventId?: number;
  /** Formats a raw feature value for display. */
  format: (raw: number) => string;
  /**
   * Attribution wording for a specific value. A yes/no feature sitting at
   * "no" still contributes, because it is being compared against its own
   * average -- but reading "it's a Saturday" on a Tuesday is simply wrong, so
   * such features supply a negated phrasing instead.
   */
  phrase?: (raw: number) => string;
  compute: (ctx: FeatureContext, dayIndex: number) => number | null;
}

/**
 * Arrays here may extend past the end of the panel: recursive forecasting
 * appends predicted values so that lag features remain computable for future
 * days. `panelLength` marks where observation ends and projection begins.
 */
export interface FeatureContext {
  panel: Panel;
  /** Numeric target series, index-aligned, extended with predictions. */
  target: (number | null)[];
  /** Other events' numeric series, extended by last-value persistence. */
  cross: Map<number, (number | null)[]>;
  /** Day-of-week per index, extended over the forecast horizon. */
  dayOfWeek: number[];
  /** Calendar date string per index, extended over the horizon. */
  dates: string[];
  panelLength: number;
}

const pct = (v: number) => `${(v * 100).toFixed(0)}%`;
const num = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(2));
const yesNo = (v: number) => (v >= 0.5 ? 'yes' : 'no');

// ---------------------------------------------------------------------------
// Calendar features: always known, including for future dates.
// ---------------------------------------------------------------------------

function calendarFeatures(historyLength: number): FeatureSpec[] {
  const specs: FeatureSpec[] = [];
  // An annual cycle cannot be estimated from a few months of data: over a
  // short history the sine and cosine terms are just a slow ramp, so they get
  // fitted to whatever trend exists and then get labelled "the time of year",
  // which is actively misleading. Only offer them once there is enough of the
  // year to see.
  const hasSeasons = historyLength >= 180;

  // Day-of-week indicators. Sunday is the reference level and is omitted so
  // the design matrix stays full rank.
  for (let d = 1; d <= 6; d++) {
    specs.push({
      key: `dow_${d}`,
      label: `it's a ${DAY_NAMES[d]}`,
      description: `Whether the day is a ${DAY_NAMES[d]} (compared against Sundays)`,
      group: 'calendar',
      availability: 'historical',
      format: yesNo,
      phrase: (raw) => (raw >= 0.5 ? `it's a ${DAY_NAMES[d]}` : `it isn't a ${DAY_NAMES[d]}`),
      compute: (ctx, i) => (ctx.dayOfWeek[i] === d ? 1 : 0),
    });
  }

  specs.push({
    key: 'is_weekend',
    label: "it's a weekend",
    description: 'Whether the day falls on Saturday or Sunday',
    group: 'calendar',
    availability: 'historical',
    format: yesNo,
    phrase: (raw) => (raw >= 0.5 ? "it's a weekend" : "it's a weekday"),
    compute: (ctx, i) => (ctx.dayOfWeek[i] === 0 || ctx.dayOfWeek[i] === 6 ? 1 : 0),
  });

  specs.push({
    key: 'day_of_month',
    label: 'the day of the month',
    description: 'Calendar date within the month (1-31)',
    group: 'calendar',
    availability: 'historical',
    format: num,
    compute: (ctx, i) => getDate(parseISO(ctx.dates[i])),
  });

  // Cyclical encodings so that the 31st sits next to the 1st, and December
  // next to January, instead of at opposite ends of a linear scale.
  if (hasSeasons) {
    specs.push({
      key: 'month_cycle_sin',
      label: 'the time of year',
      description: 'Position within the annual cycle (sine component)',
      group: 'calendar',
      availability: 'historical',
      format: (v) => v.toFixed(2),
      compute: (ctx, i) => Math.sin((2 * Math.PI * getMonth(parseISO(ctx.dates[i]))) / 12),
    });
    specs.push({
      key: 'month_cycle_cos',
      label: 'the time of year',
      description: 'Position within the annual cycle (cosine component)',
      group: 'calendar',
      availability: 'historical',
      format: (v) => v.toFixed(2),
      compute: (ctx, i) => Math.cos((2 * Math.PI * getMonth(parseISO(ctx.dates[i]))) / 12),
    });
  }

  specs.push({
    key: 'month_phase_sin',
    label: 'the point in the month',
    description: 'Position within the monthly cycle (sine component)',
    group: 'calendar',
    availability: 'historical',
    format: (v) => v.toFixed(2),
    compute: (ctx, i) => Math.sin((2 * Math.PI * (getDate(parseISO(ctx.dates[i])) - 1)) / 31),
  });
  specs.push({
    key: 'month_phase_cos',
    label: 'the point in the month',
    description: 'Position within the monthly cycle (cosine component)',
    group: 'calendar',
    availability: 'historical',
    format: (v) => v.toFixed(2),
    compute: (ctx, i) => Math.cos((2 * Math.PI * (getDate(parseISO(ctx.dates[i])) - 1)) / 31),
  });

  specs.push({
    key: 'time_index',
    label: 'the passage of time',
    description: 'Days since tracking began, which captures gradual drift',
    group: 'trend',
    availability: 'historical',
    format: (v) => `day ${num(v)}`,
    compute: (_ctx, i) => i,
  });

  return specs;
}

// ---------------------------------------------------------------------------
// Own-history features: strictly lagged, so always forecast-safe.
// ---------------------------------------------------------------------------

function lagged(arr: (number | null)[], i: number, lag: number): number | null {
  const j = i - lag;
  if (j < 0 || j >= arr.length) return null;
  const v = arr[j];
  return v === null || v === undefined ? null : v;
}

/** Mean of the `window` days ending at i-1. Requires at least half the window. */
function rollingMean(arr: (number | null)[], i: number, window: number): number | null {
  let sum = 0;
  let count = 0;
  for (let j = Math.max(0, i - window); j < i; j++) {
    const v = arr[j];
    if (v !== null && v !== undefined) {
      sum += v;
      count++;
    }
  }
  return count >= Math.max(2, Math.ceil(window / 2)) ? sum / count : null;
}

function rollingSd(arr: (number | null)[], i: number, window: number): number | null {
  const vals: number[] = [];
  for (let j = Math.max(0, i - window); j < i; j++) {
    const v = arr[j];
    if (v !== null && v !== undefined) vals.push(v);
  }
  if (vals.length < 3) return null;
  const m = vals.reduce((a, b) => a + b, 0) / vals.length;
  return Math.sqrt(vals.reduce((a, b) => a + (b - m) ** 2, 0) / (vals.length - 1));
}

function historyFeatures(name: string, isBoolean: boolean, hasZeros: boolean): FeatureSpec[] {
  const specs: FeatureSpec[] = [];
  const unitFmt = isBoolean ? yesNo : num;

  for (const lag of [1, 2, 7]) {
    const when = lag === 1 ? 'yesterday' : lag === 2 ? 'two days ago' : 'the same day last week';
    specs.push({
      key: `self_lag_${lag}`,
      label: `${name} ${when}`,
      description: `The value of ${name} ${when}`,
      group: 'history',
      availability: 'historical',
      format: unitFmt,
      phrase: isBoolean
        ? (raw) => (raw >= 0.5 ? `${name} happened ${when}` : `${name} did not happen ${when}`)
        : undefined,
      compute: (ctx, i) => lagged(ctx.target, i, lag),
    });
  }

  for (const window of [3, 7, 28]) {
    specs.push({
      key: `self_mean_${window}`,
      label: `your ${name} over the last ${window} days`,
      description: `Average ${name} across the ${window} days before this one`,
      group: 'history',
      availability: 'historical',
      format: isBoolean ? pct : num,
      compute: (ctx, i) => rollingMean(ctx.target, i, window),
    });
  }

  specs.push({
    key: 'self_sd_7',
    label: `how erratic ${name} has been`,
    description: `Standard deviation of ${name} over the previous 7 days`,
    group: 'momentum',
    availability: 'historical',
    format: num,
    compute: (ctx, i) => rollingSd(ctx.target, i, 7),
  });

  // A streak only means something if the event can actually be absent. For a
  // series that is always positive (hours slept, weight) the "streak" is just
  // the day index, which duplicates the time trend and is perfectly collinear
  // with it -- so these two features are only offered when zeros exist.
  if (hasZeros) {
    specs.push({
      key: 'self_streak',
      label: `your current ${name} streak`,
      description: `Consecutive days immediately before this one with ${name} recorded above zero`,
      group: 'momentum',
      availability: 'historical',
      format: (v) => `${num(v)} days`,
      compute: (ctx, i) => {
        let streak = 0;
        for (let j = i - 1; j >= 0; j--) {
          const v = ctx.target[j];
          if (v === null || v === undefined || v <= 0) break;
          streak++;
        }
        return streak;
      },
    });

    specs.push({
      key: 'self_days_since',
      label: `days since ${name} last happened`,
      description: `How long it has been since ${name} was last recorded above zero`,
      group: 'momentum',
      availability: 'historical',
      format: (v) => `${num(v)} days`,
      compute: (ctx, i) => {
        for (let j = i - 1, k = 1; j >= 0; j--, k++) {
          const v = ctx.target[j];
          if (v !== null && v !== undefined && v > 0) return k;
        }
        return Math.min(i, 60);
      },
    });
  }

  // The same weekday historically , captures "Mondays are different" through
  // the target's own past rather than through a dummy variable.
  specs.push({
    key: 'self_same_weekday_mean',
    label: `your usual ${name} on this weekday`,
    description: `Average ${name} on previous occurrences of this same weekday`,
    group: 'rhythm',
    availability: 'historical',
    format: isBoolean ? pct : num,
    compute: (ctx, i) => {
      const dow = ctx.dayOfWeek[i];
      let sum = 0;
      let count = 0;
      for (let j = i - 7; j >= 0; j -= 7) {
        if (ctx.dayOfWeek[j] !== dow) continue;
        const v = ctx.target[j];
        if (v !== null && v !== undefined) {
          sum += v;
          count++;
        }
      }
      return count >= 2 ? sum / count : null;
    },
  });

  return specs;
}

// ---------------------------------------------------------------------------
// Cross-event features.
// ---------------------------------------------------------------------------

function crossEventFeatures(others: EventSeries[]): FeatureSpec[] {
  const specs: FeatureSpec[] = [];

  for (const s of others) {
    const id = s.event.id;
    const name = s.event.name;
    const isBoolean = s.event.type === 'boolean';
    const fmt = isBoolean ? yesNo : num;

    // Same-day: only valid for nowcasting.
    specs.push({
      key: `cross_${id}_lag0`,
      label: `${name} today`,
      description: `The value of ${name} recorded on the same day`,
      group: 'cross-event',
      availability: 'same-day',
      sourceEventId: id,
      format: fmt,
      phrase: isBoolean
        ? (raw) => (raw >= 0.5 ? `${name} happened today` : `${name} did not happen today`)
        : undefined,
      compute: (ctx, i) => lagged(ctx.cross.get(id) ?? [], i, 0),
    });

    specs.push({
      key: `cross_${id}_lag1`,
      label: `${name} yesterday`,
      description: `The value of ${name} on the previous day`,
      group: 'cross-event',
      availability: 'historical',
      sourceEventId: id,
      format: fmt,
      phrase: isBoolean
        ? (raw) => (raw >= 0.5 ? `${name} happened yesterday` : `${name} did not happen yesterday`)
        : undefined,
      compute: (ctx, i) => lagged(ctx.cross.get(id) ?? [], i, 1),
    });

    specs.push({
      key: `cross_${id}_mean_7`,
      label: `your ${name} over the last week`,
      description: `Average ${name} across the 7 days before this one`,
      group: 'cross-event',
      availability: 'historical',
      sourceEventId: id,
      format: isBoolean ? pct : num,
      compute: (ctx, i) => rollingMean(ctx.cross.get(id) ?? [], i, 7),
    });
  }

  return specs;
}

export interface FeatureSet {
  specs: FeatureSpec[];
  /** Feature matrix rows, one per day index; null entries mark unusable rows. */
  matrix: (number | null)[][];
}

/**
 * Assemble the candidate feature set for one target event.
 * `includeSameDay` governs nowcast vs forecast mode.
 */
export function buildFeatureSpecs(
  panel: Panel,
  targetSeries: EventSeries,
  includeSameDay: boolean
): FeatureSpec[] {
  const others = panel.series.filter((s) => s.event.id !== targetSeries.event.id);
  const hasZeros = targetSeries.values.some(
    (v, i) => targetSeries.observed[i] && v !== null && v <= 0
  );
  const specs = [
    ...calendarFeatures(panel.dates.length),
    ...historyFeatures(targetSeries.event.name, targetSeries.event.type === 'boolean', hasZeros),
    ...crossEventFeatures(others),
  ];
  return includeSameDay ? specs : specs.filter((s) => s.availability === 'historical');
}

/** Build the feature context, optionally extended over a forecast horizon. */
export function buildContext(
  panel: Panel,
  targetSeries: EventSeries,
  extraDates: string[] = []
): FeatureContext {
  const dates = [...panel.dates, ...extraDates];
  const dayOfWeek = dates.map((d) => getDay(parseISO(d)));

  const target: (number | null)[] = [...targetSeries.values];
  for (let i = 0; i < extraDates.length; i++) target.push(null);

  const cross = new Map<number, (number | null)[]>();
  for (const s of panel.series) {
    if (s.event.id === targetSeries.event.id) continue;
    const arr: (number | null)[] = [...s.values];
    // Persist the last observed value across the horizon: the most defensible
    // assumption absent its own forecast, and clearly labelled as such.
    const last = s.lastObservedIndex >= 0 ? s.values[s.lastObservedIndex] : null;
    for (let i = 0; i < extraDates.length; i++) arr.push(last);
    cross.set(s.event.id, arr);
  }

  return { panel, target, cross, dayOfWeek, dates, panelLength: panel.dates.length };
}

/** Evaluate every spec at one day index. */
export function computeRow(
  specs: FeatureSpec[],
  ctx: FeatureContext,
  dayIndex: number
): (number | null)[] {
  return specs.map((s) => {
    const v = s.compute(ctx, dayIndex);
    return v === null || v === undefined || !Number.isFinite(v) ? null : v;
  });
}

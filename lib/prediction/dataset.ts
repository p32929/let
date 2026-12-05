/**
 * Builds the daily panel the engine trains on.
 *
 * The one rule this module exists to enforce: a day with no recorded value is
 * not a zero. Keeping missingness explicit is what separates a statistic from
 * a fabrication, so every series carries a parallel `observed` mask and every
 * downstream consumer must respect it.
 */
import { format, parseISO, eachDayOfInterval, differenceInCalendarDays, addDays } from 'date-fns';
import type { Event, EventValue, EventType } from '@/types/events';

/** How a gap in the record is interpreted. */
export type GapPolicy =
  /** A gap is unknown and the day is excluded from that event's statistics. */
  | 'missing'
  /**
   * A boolean gap on a day the user logged *something else* counts as "no",
   * because tapping nothing is how you record not doing a habit. Gaps on days
   * with no activity at all stay missing, as do gaps before the event existed.
   */
  | 'active-days-are-no';

export interface EventSeries {
  event: Event;
  /** Parallel to `dates`. Numeric encoding: boolean -> 0/1, number -> value. */
  values: (number | null)[];
  /** Parallel to `dates`. Raw strings for string-typed events. */
  rawValues: (string | null)[];
  /** Parallel to `dates`. False where the value is unknown. */
  observed: boolean[];
  /** Index of the first day this event was ever recorded, or -1. */
  firstObservedIndex: number;
  lastObservedIndex: number;
  /** Observed days / days since the event first appeared. */
  coverage: number;
  observedCount: number;
  /** For string events, the distinct values seen, most frequent first. */
  categories: string[];
}

export interface Panel {
  /** Contiguous ascending date axis, 'yyyy-MM-dd'. */
  dates: string[];
  /** Day of week per date, 0 = Sunday. */
  dayOfWeek: number[];
  series: EventSeries[];
  /** True where the user recorded at least one value that day. */
  activeDays: boolean[];
  gapPolicy: GapPolicy;
  /** Number of days with any activity. */
  activeDayCount: number;
}

function parseNumeric(value: string, type: EventType): number | null {
  if (type === 'boolean') return value === 'true' || value === '1' ? 1 : 0;
  if (type === 'number') {
    const n = parseFloat(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/**
 * Assemble a contiguous daily panel from raw rows.
 *
 * The axis runs from the first recorded day to `today` so that a run of
 * untracked recent days is visible as a gap rather than silently truncated.
 */
export function buildPanel(
  events: Event[],
  values: EventValue[],
  today: Date,
  gapPolicy: GapPolicy = 'active-days-are-no'
): Panel | null {
  if (events.length === 0 || values.length === 0) return null;

  const todayStr = format(today, 'yyyy-MM-dd');
  let minDate = values[0].date;
  for (const v of values) if (v.date < minDate) minDate = v.date;

  const start = parseISO(minDate);
  const end = parseISO(todayStr);
  if (differenceInCalendarDays(end, start) < 0) return null;

  const dates = eachDayOfInterval({ start, end }).map((d) => format(d, 'yyyy-MM-dd'));
  const indexOfDate = new Map(dates.map((d, i) => [d, i]));
  const dayOfWeek = dates.map((d) => parseISO(d).getDay());

  // Bucket rows by event, then by date index.
  const byEvent = new Map<number, Map<number, EventValue>>();
  const activeDays = new Array(dates.length).fill(false);
  for (const v of values) {
    const di = indexOfDate.get(v.date);
    if (di === undefined) continue;
    if (!byEvent.has(v.eventId)) byEvent.set(v.eventId, new Map());
    byEvent.get(v.eventId)!.set(di, v);
    activeDays[di] = true;
  }

  const series: EventSeries[] = events.map((event) => {
    const rows = byEvent.get(event.id) ?? new Map<number, EventValue>();

    const valuesOut: (number | null)[] = new Array(dates.length).fill(null);
    const rawOut: (string | null)[] = new Array(dates.length).fill(null);
    const observed: boolean[] = new Array(dates.length).fill(false);

    let firstObservedIndex = -1;
    let lastObservedIndex = -1;
    for (const di of rows.keys()) {
      if (firstObservedIndex < 0 || di < firstObservedIndex) firstObservedIndex = di;
      if (di > lastObservedIndex) lastObservedIndex = di;
    }

    for (let i = 0; i < dates.length; i++) {
      const row = rows.get(i);
      if (row) {
        rawOut[i] = row.value;
        valuesOut[i] = parseNumeric(row.value, event.type);
        // An empty string is a touched-but-blank text entry: not information.
        observed[i] = !(event.type === 'string' && row.value.trim() === '');
        if (!observed[i]) { rawOut[i] = null; valuesOut[i] = null; }
        continue;
      }
      // No row for this day. Apply the gap policy.
      if (
        gapPolicy === 'active-days-are-no' &&
        event.type === 'boolean' &&
        activeDays[i] &&
        firstObservedIndex >= 0 &&
        i >= firstObservedIndex
      ) {
        valuesOut[i] = 0;
        rawOut[i] = 'false';
        observed[i] = true;
      }
    }

    let observedCount = 0;
    for (const o of observed) if (o) observedCount++;

    const span = firstObservedIndex >= 0 ? dates.length - firstObservedIndex : 0;

    // Category inventory for string events, most frequent first.
    const freq = new Map<string, number>();
    if (event.type === 'string') {
      for (let i = 0; i < dates.length; i++) {
        const raw = rawOut[i];
        if (!observed[i] || !raw) continue;
        // Comma-separated entries are treated as multi-select tags.
        for (const part of raw.split(',')) {
          const tag = part.trim().toLowerCase();
          if (tag) freq.set(tag, (freq.get(tag) ?? 0) + 1);
        }
      }
    }

    return {
      event,
      values: valuesOut,
      rawValues: rawOut,
      observed,
      firstObservedIndex,
      lastObservedIndex,
      coverage: span > 0 ? observedCount / span : 0,
      observedCount,
      categories: [...freq.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k),
    };
  });

  let activeDayCount = 0;
  for (const a of activeDays) if (a) activeDayCount++;

  return { dates, dayOfWeek, series, activeDays, gapPolicy, activeDayCount };
}

/** Extend a panel's date axis forward by `horizon` days, for forecasting. */
export function futureDates(panel: Panel, horizon: number): string[] {
  const last = parseISO(panel.dates[panel.dates.length - 1]);
  return Array.from({ length: horizon }, (_, i) => format(addDays(last, i + 1), 'yyyy-MM-dd'));
}

/** The subset of day indices where every listed series is observed. */
export function completeCaseIndices(series: EventSeries[], from = 0): number[] {
  if (series.length === 0) return [];
  const n = series[0].observed.length;
  const out: number[] = [];
  for (let i = from; i < n; i++) {
    if (series.every((s) => s.observed[i])) out.push(i);
  }
  return out;
}

/** Tag membership for a string-typed event on a given day. */
export function hasTag(s: EventSeries, dayIndex: number, tag: string): boolean | null {
  if (!s.observed[dayIndex]) return null;
  const raw = s.rawValues[dayIndex];
  if (!raw) return null;
  return raw.split(',').some((p) => p.trim().toLowerCase() === tag);
}

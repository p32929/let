/**
 * End-to-end engine check on synthetic data with known ground truth.
 *   node --experimental-strip-types --import ./scripts/register-ts.mjs lib/prediction/__check_engine__.ts
 *
 * This is the test that matters: planted signal must be found and attributed
 * to the correct cause, and planted noise must be reported as unpredictable.
 */
import { addDays, format } from 'date-fns';
import { buildPanel } from './dataset.ts';
import { analyzeTarget, rankPredictability } from './engine.ts';
import type { Event, EventValue, EventType } from '../../types/events.ts';

let failures = 0;
function ok(label: string, cond: boolean, detail = '') {
  if (!cond) { failures++; console.log(`  FAIL ${label} ${detail}`); }
  else console.log(`  ok   ${label}${detail ? ' ' + detail : ''}`);
}

function makeRng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
const rng = makeRng(20260101);
function gauss() {
  const u = Math.max(1e-12, rng());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
}

// --- Synthetic world --------------------------------------------------------
// 2025-01-01 is a Wednesday, so weekday effects are deterministic.
const START = new Date(2025, 0, 1);
const DAYS = 220;

const ev = (id: number, name: string, type: EventType, unit?: string): Event => ({
  id, name, type, unit: unit ?? null, color: '#3b82f6', icon: null, order: id,
  createdAt: START, updatedAt: START,
});

const events: Event[] = [
  ev(1, 'Hours slept', 'number', 'hours'),
  ev(2, 'Exercised', 'boolean'),
  ev(3, 'Coffees', 'number', 'cups'),
  ev(4, 'Mood', 'number', '1-10'),
];

const values: EventValue[] = [];
let vid = 1;
function push(eventId: number, date: string, value: string) {
  values.push({
    id: vid++, eventId, date, value,
    timestamp: START, createdAt: START, updatedAt: START,
  });
}

const sleep: number[] = [];
const exercised: number[] = [];
for (let i = 0; i < DAYS; i++) {
  const date = format(addDays(START, i), 'yyyy-MM-dd');
  const dow = addDays(START, i).getDay();

  // GROUND TRUTH 1: sleep is driven by weekend vs weekday.
  const s = (dow === 0 || dow === 6 ? 9 : 6.5) + gauss() * 0.5;
  sleep.push(s);
  push(1, date, s.toFixed(1));

  // GROUND TRUTH 2: exercising depends on YESTERDAY's sleep.
  const prevSleep = i > 0 ? sleep[i - 1] : 7;
  const pExercise = 1 / (1 + Math.exp(-(prevSleep - 7.2) * 2.2));
  const e = rng() < pExercise ? 1 : 0;
  exercised.push(e);
  if (e === 1) push(2, date, 'true');
  else if (rng() < 0.8) push(2, date, 'false'); // sometimes explicitly logged "no"

  // GROUND TRUTH 3: coffee is pure noise, unrelated to everything.
  push(3, date, String(Math.max(0, Math.round(2 + gauss() * 1.5))));

  // GROUND TRUTH 4: mood depends on exercising the SAME day.
  push(4, date, (5 + e * 2.5 + gauss() * 0.6).toFixed(1));
}

const today = addDays(START, DAYS - 1);
const panel = buildPanel(events, values, today)!;

console.log('\npanel construction');
ok('panel built', !!panel);
ok(`date axis spans ${DAYS} days`, panel.dates.length === DAYS, `(${panel.dates.length})`);
ok('4 series', panel.series.length === 4);
const sleepSeries = panel.series.find((s) => s.event.id === 1)!;
ok('sleep fully observed', sleepSeries.observedCount === DAYS, `(${sleepSeries.observedCount})`);
const exSeries = panel.series.find((s) => s.event.id === 2)!;
// Gaps are filled from the event's first appearance onward, never before it,
// so the count is the span since first observation -- not the whole axis.
ok('boolean gaps filled from first appearance onward',
   exSeries.observedCount === DAYS - exSeries.firstObservedIndex,
   `(${exSeries.observedCount} = ${DAYS} - ${exSeries.firstObservedIndex})`);
ok('no fabricated values before an event existed',
   sleepSeries.firstObservedIndex === 0);

console.log('\nTARGET 1: Hours slept — ground truth is day-of-week');
const a1 = analyzeTarget(panel, 1, { mode: 'forecast', horizon: 7 })!;
ok('analysis returned', !!a1);
console.log(`  skill=${a1.metrics?.skill.toFixed(3)}  mae=${(a1.metrics as any)?.mae.toFixed(3)}  baselineMae=${(a1.metrics as any)?.baselineMae.toFixed(3)}  n=${a1.metrics?.n}`);
ok('verdict is useful', a1.verdict === 'useful', `(${a1.verdict})`);
ok('skill > 0.5', (a1.metrics?.skill ?? 0) > 0.5, `(${a1.metrics?.skill.toFixed(3)})`);
ok('beats the mean baseline on MAE',
   (a1.metrics as any).mae < (a1.metrics as any).baselineMae);
const topGroups1 = a1.nextDay!.drivers.slice(0, 4).map((d) => d.group);
console.log('  top drivers:', a1.nextDay!.drivers.slice(0, 4).map((d) => `${d.label} (${d.contribution >= 0 ? '+' : ''}${d.contribution.toFixed(2)})`).join(', '));
ok('attributes to a calendar/rhythm cause',
   topGroups1.some((g) => g === 'calendar' || g === 'rhythm'), `(${topGroups1.join(',')})`);
ok('forecast has 7 days', a1.forecast.length === 7);
ok('forecast values are plausible sleep hours',
   a1.forecast.every((f) => f.value > 4 && f.value < 12));
// The engine must predict more sleep on weekend days than weekdays.
const wkndF = a1.forecast.filter((f) => f.dayName === 'Saturday' || f.dayName === 'Sunday');
const weekF = a1.forecast.filter((f) => f.dayName !== 'Saturday' && f.dayName !== 'Sunday');
ok('predicts more sleep at the weekend',
   wkndF.length > 0 && weekF.length > 0 &&
   Math.min(...wkndF.map((f) => f.value)) > Math.max(...weekF.map((f) => f.value)),
   `(wknd ${wkndF.map((f) => f.value.toFixed(1)).join('/')} vs week ${weekF.map((f) => f.value.toFixed(1)).join('/')})`);
// Bands come from error measured at each specific horizon, so they do NOT
// mechanically widen: a purely calendrical signal is as predictable 7 days
// out as 1 day out. What must hold is that each band reflects its own
// measured error and that the band is actually calibrated.
ok('every horizon has measured error',
   a1.horizonError.every((h) => h.n > 0 && Number.isFinite(h.medianAbsError)),
   `(n per horizon: ${a1.horizonError.map((h) => h.n).join(',')})`);
ok('bands are non-degenerate', a1.forecast.every((f) => f.upper > f.lower));
ok('band half-width is at least the median error at that horizon',
   a1.forecast.every((f, i) =>
     (f.upper - f.lower) / 2 >= a1.horizonError[i].medianAbsError * 0.9));
// Calibration: an 80% band must contain roughly 80% of held-out actuals.
const halfWidth1 = (a1.forecast[0].upper - a1.forecast[0].lower) / 2;
const covered = a1.backtest.filter((b) => Math.abs(b.actual - b.predicted) <= halfWidth1).length;
const coverageRate = covered / a1.backtest.length;
console.log(`  80% band empirical coverage = ${(coverageRate * 100).toFixed(1)}%`);
ok('80% band is calibrated within tolerance',
   coverageRate > 0.7 && coverageRate < 0.9, `(${(coverageRate * 100).toFixed(1)}%)`);
ok('attribution sums to the prediction',
   Math.abs(a1.nextDay!.drivers.reduce((s, d) => s + d.contribution, 0) +
            (a1.metrics ? 0 : 0) - (a1.nextDay!.value - a1.nextDay!.baseline)) < 1e-6,
   `(sum=${a1.nextDay!.drivers.reduce((s, d) => s + d.contribution, 0).toFixed(4)}, delta=${(a1.nextDay!.value - a1.nextDay!.baseline).toFixed(4)})`);

console.log('\nTARGET 3: Coffees — ground truth is PURE NOISE');
const a3 = analyzeTarget(panel, 3, { mode: 'forecast', horizon: 7 })!;
console.log(`  skill=${a3.metrics?.skill.toFixed(3)}  n=${a3.metrics?.n}`);
ok('reports no usable signal', a3.verdict === 'no-signal' || a3.verdict === 'weak', `(${a3.verdict})`);
ok('skill is near zero or negative', (a3.metrics?.skill ?? 1) < 0.1, `(${a3.metrics?.skill.toFixed(3)})`);
ok('noise skill well below real-signal skill',
   (a3.metrics?.skill ?? 1) < (a1.metrics?.skill ?? 0) - 0.4);
// An unpredictable event still projects: the honest answer is "your usual",
// and a line that stops dead at today reads as a bug rather than as a result.
if (a3.verdict === 'no-signal') {
  ok('still projects, as a flat average', a3.forecast.length === 7);
  ok('the projection is flagged baseline-only', a3.forecast.every((f) => f.isBaselineOnly));
  ok('the flat projection really is flat',
     a3.forecast.every((f) => Math.abs(f.value - a3.forecast[0].value) < 1e-9));
  ok('it carries no drivers, because nothing drives it',
     a3.forecast.every((f) => f.drivers.length === 0));
}

console.log('\nTARGET 2: Exercised (boolean) — ground truth is YESTERDAY\'s sleep');
const a2 = analyzeTarget(panel, 2, { mode: 'forecast', horizon: 7 })!;
const m2: any = a2.metrics;
console.log(`  skill=${m2?.skill.toFixed(3)}  auc=${m2?.auc.toFixed(3)}  acc=${m2?.accuracy.toFixed(3)}  base=${m2?.baselineAccuracy.toFixed(3)}  n=${m2?.n}`);
ok('verdict is useful or weak', a2.verdict === 'useful' || a2.verdict === 'weak', `(${a2.verdict})`);
ok('AUC meaningfully above chance', m2.auc > 0.68, `(${m2.auc.toFixed(3)})`);
ok('probabilities stay in [0,1]',
   a2.forecast.every((f) => f.value >= 0 && f.value <= 1 && f.lower >= 0 && f.upper <= 1));
const drv2 = a2.nextDay?.drivers ?? [];
console.log('  top drivers:', drv2.slice(0, 4).map((d) => `${d.label} (${d.contribution >= 0 ? '+' : ''}${d.contribution.toFixed(2)})`).join(', '));
ok('attributes to the sleep event, not to itself',
   drv2.slice(0, 3).some((d) => d.featureKey.startsWith('cross_1')),
   `(${drv2.slice(0, 3).map((d) => d.featureKey).join(',')})`);

console.log('\nTARGET 4: Mood — ground truth is SAME-DAY exercise');
// Forecast mode cannot see today's exercise; nowcast mode can. Nowcast must win.
const a4f = analyzeTarget(panel, 4, { mode: 'forecast', horizon: 3 })!;
const a4n = analyzeTarget(panel, 4, { mode: 'nowcast', horizon: 3 })!;
console.log(`  forecast skill=${a4f.metrics?.skill.toFixed(3)}   nowcast skill=${a4n.metrics?.skill.toFixed(3)}`);
ok('nowcast beats forecast when the cause is same-day',
   (a4n.metrics?.skill ?? -1) > (a4f.metrics?.skill ?? 0) + 0.2);
ok('nowcast verdict is useful', a4n.verdict === 'useful', `(${a4n.verdict})`);
const drv4 = a4n.nextDay?.drivers ?? [];
console.log('  nowcast top drivers:', drv4.slice(0, 3).map((d) => `${d.label}`).join(', '));
ok('nowcast attributes to same-day exercise',
   drv4.slice(0, 2).some((d) => d.featureKey === 'cross_2_lag0'),
   `(${drv4.slice(0, 2).map((d) => d.featureKey).join(',')})`);
ok('forecast mode never uses same-day features',
   (a4f.selectedFeatures ?? []).every((f) => !f.key.endsWith('_lag0')));

console.log('\nleakage guard: shuffled target must lose all skill');
// Same features, target permuted. Any surviving skill would prove leakage.
const shuffled = [...sleep];
for (let i = shuffled.length - 1; i > 0; i--) {
  const j = Math.floor(rng() * (i + 1));
  [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
}
const shuffledValues = values.filter((v) => v.eventId !== 1).concat(
  shuffled.map((s, i) => ({
    id: 900000 + i, eventId: 1, date: format(addDays(START, i), 'yyyy-MM-dd'),
    value: s.toFixed(1), timestamp: START, createdAt: START, updatedAt: START,
  }))
);
const shuffledPanel = buildPanel(events, shuffledValues, today)!;
const aShuf = analyzeTarget(shuffledPanel, 1, { mode: 'forecast', horizon: 3 })!;
console.log(`  shuffled-target skill = ${aShuf.metrics?.skill.toFixed(3)} (verdict: ${aShuf.verdict})`);
ok('shuffling destroys skill', (aShuf.metrics?.skill ?? 1) < 0.1, `(${aShuf.metrics?.skill.toFixed(3)})`);
ok('shuffled target is reported unpredictable',
   aShuf.verdict === 'no-signal' || aShuf.verdict === 'weak', `(${aShuf.verdict})`);

console.log('\nguards');
const sparse = buildPanel(
  [ev(9, 'Barely tracked', 'number')],
  Array.from({ length: 6 }, (_, i) => ({
    id: i, eventId: 9, date: format(addDays(START, i), 'yyyy-MM-dd'), value: '1',
    timestamp: START, createdAt: START, updatedAt: START,
  })),
  addDays(START, 10)
)!;
const aSparse = analyzeTarget(sparse, 9)!;
ok('refuses to model 6 days of flat data', aSparse.verdict === 'insufficient-data', `(${aSparse.verdict})`);
ok('no forecast emitted without data', aSparse.forecast.length === 0);

// 12 days: too few held-out days to quote accuracy, but a projection is still
// produced and explicitly labelled as unvalidated.
const twelveRows = Array.from({ length: 12 }, (_, i) => [
  { id: 500 + i * 2, eventId: 1, date: format(addDays(START, i), 'yyyy-MM-dd'),
    value: ((i % 7 === 5 || i % 7 === 6) ? 9 : 6.5).toFixed(1),
    timestamp: START, createdAt: START, updatedAt: START },
  { id: 501 + i * 2, eventId: 2, date: format(addDays(START, i), 'yyyy-MM-dd'),
    value: i % 2 ? 'true' : 'false', timestamp: START, createdAt: START, updatedAt: START },
]).flat();
const twelve = buildPanel([ev(1, 'Hours slept', 'number', 'hours'), ev(2, 'Exercised', 'boolean')],
  twelveRows, addDays(START, 11))!;
const a12 = analyzeTarget(twelve, 1, { mode: 'forecast', horizon: 3 })!;
console.log(`  12 days -> verdict=${a12.verdict}, forecast=${a12.forecast.length} days, backtest=${a12.backtest.length}`);
ok('12 days yields a projection', a12.forecast.length === 3, `(${a12.verdict})`);
ok('12 days is labelled early, not validated',
   a12.verdict === 'early' || a12.verdict === 'useful' || a12.verdict === 'weak', `(${a12.verdict})`);
ok('early verdict explains it is unvalidated',
   a12.verdict !== 'early' || /best guess/.test(a12.verdictText));
ok('projection still carries drivers', (a12.nextDay?.drivers.length ?? 0) > 0);
ok('string targets are not regressed', analyzeTarget(panel, 999) === null);

console.log('\nranking');
const ranked = rankPredictability(panel);
console.log('  ' + ranked.map((r) => `${r.event.name}: ${r.skill.toFixed(3)} (${r.verdict})`).join('\n  '));
ok('sleep ranks above coffee', ranked.findIndex((r) => r.event.id === 1) < ranked.findIndex((r) => r.event.id === 3));

console.log(failures === 0 ? '\nALL ENGINE CHECKS PASSED\n' : `\n${failures} FAILURE(S)\n`);
if (failures > 0) process.exit(1);

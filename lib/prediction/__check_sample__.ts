/**
 * Sanity-check the shipped sample data.
 *
 * Sample data is a product surface: it is the first thing a new user sees on
 * the Findings screen. If the relationships inside it are not the ones a person
 * would recognise, the engine looks broken even when it is correct. This
 * replays the exact generator and asserts the findings come out recognisable.
 */
import { addDays, format, subDays } from 'date-fns';
import { buildPanel } from './dataset.ts';
import { minePatterns } from './patterns.ts';
import { analyzeTarget } from './engine.ts';
import type { Event, EventValue, EventType } from '../../types/events.ts';

let failures = 0;
function ok(label: string, cond: boolean, detail = '') {
  if (!cond) {
    failures++;
    console.log(`  FAIL ${label} ${detail}`);
  } else console.log(`  ok   ${label}${detail ? ' ' + detail : ''}`);
}

// The generator is imported, not re-implemented. The previous copy had to be
// kept in sync by hand and twice was not.
import { generateSampleRows, SAMPLE_EVENTS } from '../sample-data-generator.ts';

const DAYS = 90;
const TODAY = new Date(2026, 0, 15);

const events: Event[] = SAMPLE_EVENTS.map((e, i) => ({
  id: i + 1,
  name: e.name,
  type: e.type as EventType,
  unit: (e as { unit?: string }).unit ?? null,
  color: (e as { color: string }).color,
  icon: null,
  order: i,
  createdAt: TODAY,
  updatedAt: TODAY,
}));

function rowsFor(todayDate: Date): EventValue[] {
  return generateSampleRows(
    todayDate,
    events.map((e) => e.id)
  ).map((r, i) => ({
    id: i + 1,
    eventId: r.eventId,
    date: r.date,
    value: r.value,
    timestamp: todayDate,
    createdAt: todayDate,
    updatedAt: todayDate,
  }));
}

const values = rowsFor(TODAY);
const skipped = DAYS - new Set(values.map((v) => v.date)).size;

const panel = buildPanel(events, values, TODAY)!;
const result = minePatterns(panel, 0.1);

console.log(`\n${result.hypothesesTested} relationships checked`);
console.log(
  `confirmed ${result.confirmed.length} · emerging ${result.emerging.length} · early ${result.early.length}\n`
);
console.log('--- what a new user would read at the top of Findings ---');
for (const f of result.findings.slice(0, 10)) {
  console.log(`  [${f.tier}] ${f.statement}`);
  console.log(
    `          ${f.effectDisplay}${f.ciDisplay ? `  (95% CI ${f.ciDisplay})` : ''}  n=${f.n}`
  );
}

console.log('\nsize and shape');
ok('loads fast: under 800 entries', values.length < 800, `(${values.length})`);
ok('three months of history', panel.dates.length === DAYS, `(${panel.dates.length})`);
ok('9 events', panel.series.length === 9, `(${panel.series.length})`);
ok('has realistic gaps', skipped >= 2 && skipped <= 14, `(${skipped} skipped)`);
// The home screen is the first thing a new user sees: today must have data.
const lastDate = format(TODAY, 'yyyy-MM-dd');
ok(
  'today is always populated',
  values.some((v) => v.date === lastDate),
  `(entries today: ${values.filter((v) => v.date === lastDate).length})`
);
ok(
  'the last four days are all populated',
  [0, 1, 2, 3].every((d) => values.some((v) => v.date === format(subDays(TODAY, d), 'yyyy-MM-dd')))
);
// Weekends are recorded as "off" rather than left blank: an explicit value is
// more useful than a gap, and it gives the miner something to compare against.
ok(
  '"Worked from" distinguishes office, home and off',
  new Set(values.filter((v) => v.eventId === 9).map((v) => v.value)).size === 3,
  `(${[...new Set(values.filter((v) => v.eventId === 9).map((v) => v.value))].join(',')})`
);

console.log('\nthe planted relationships must surface, and be recognisable');
const has = (pred: (s: string) => boolean) =>
  result.findings.some((f) => pred(f.statement.toLowerCase()));
ok(
  'drinking shortens the night that follows',
  has((s) => s.includes('alcohol') && s.includes('sleep'))
);
ok(
  'a bad night shows up in coffee',
  has((s) => s.includes('coffee') && (s.includes('slept well') || s.includes('sleep')))
);
ok(
  'sleeping well relates to exercising',
  has((s) => s.includes('exercised') && s.includes('slept well'))
);
ok(
  'exercise relates to mood',
  has((s) => s.includes('mood') && s.includes('exercised'))
);
ok(
  'sleep quality relates to mood',
  has((s) => s.includes('mood') && s.includes('slept well'))
);
ok(
  'weekends show up somewhere',
  has((s) => s.includes('weekend') || s.includes('saturday') || s.includes('sunday'))
);
ok(
  'screen time relates to something',
  has((s) => s.includes('screen time'))
);

console.log('\nthe grading must be believable, not all-confirmed and not all-early');
ok('some findings reach confirmed', result.confirmed.length >= 3, `(${result.confirmed.length})`);
ok('not everything is confirmed', result.confirmed.length < result.findings.length * 0.6);
ok(
  'near-duplicate findings are collapsed',
  result.findings.length < 120,
  `(${result.findings.length})`
);
// The whole point of the calendar families: these are the sentences a person
// would actually say about their own month.
const says = (re: RegExp) => result.findings.some((f) => re.test(f.statement));
ok('it finds a weekend effect', says(/at weekends/i));
ok(
  'it names a specific weekday',
  says(/ on (Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)s/i)
);
ok('it finds a part-of-month effect', says(/(start|end) of the month|week before month end/i));
ok(
  'findings explain what else was happening',
  result.confirmed.filter((f) => f.context.length > 0).length >= 5,
  `(${result.confirmed.filter((f) => f.context.length > 0).length} with context)`
);
ok(
  "context never repeats the finding's own events",
  result.findings.every((f) => f.context.every((c) => !f.events.some((e) => e.id === c.eventId)))
);
ok(
  'every confirmed finding has a real sample behind it',
  result.confirmed.every((f) => f.minGroupSize >= 4 && f.n >= 12)
);

console.log('\npredictions work on this data');
const mood = analyzeTarget(panel, 4, { mode: 'nowcast', horizon: 7 })!;
console.log(
  `  Mood (nowcast): verdict=${mood.verdict}, skill=${mood.metrics?.skill.toFixed(3)}, tested on ${mood.metrics?.n} days`
);
ok(
  'mood is predictable from the other habits',
  mood.verdict === 'useful' || mood.verdict === 'weak',
  `(${mood.verdict})`
);
ok('mood forecast is produced', mood.forecast.length === 7);
ok(
  'mood prediction stays in range',
  mood.forecast.every((f) => f.value >= 1 && f.value <= 10)
);
const drivers = mood.nextDay?.drivers ?? [];
console.log(
  '  top drivers:',
  drivers
    .slice(0, 3)
    .map((d) => d.label)
    .join(', ')
);
ok(
  'mood attribution names a real cause',
  drivers.slice(0, 4).some((d) => /slept well|exercised|screen|alcohol/i.test(d.label)),
  `(${drivers
    .slice(0, 4)
    .map((d) => d.label)
    .join(' | ')})`
);

const sleep = analyzeTarget(panel, 1, { mode: 'forecast', horizon: 7 })!;
console.log(
  `  Sleep (forecast): verdict=${sleep.verdict}, skill=${sleep.metrics?.skill.toFixed(3)}`
);
ok(
  'sleep analysis returns something usable',
  sleep.verdict !== 'insufficient-data',
  `(${sleep.verdict})`
);

// --- robustness across calendar alignments ---------------------------------
// The generator derives weekends from real dates while consuming the RNG in
// order, so a different "today" produces a different realisation. The demo has
// to hold up whatever day a user happens to open it on, which a single fixed
// date cannot prove.
console.log('\nthe same data must behave on any start date');

function generateFor(todayDate: Date) {
  return buildPanel(events, rowsFor(todayDate), todayDate)!;
}

for (const label of ['Jan', 'Apr', 'Jul', 'Oct']) {
  const month = { Jan: 0, Apr: 3, Jul: 6, Oct: 9 }[label]!;
  const p = generateFor(new Date(2026, month, 12));
  const mined = minePatterns(p, 0.1);
  const modellableIds = p.series.filter((x) => x.event.type !== 'string').map((x) => x.event.id);

  // Every event is drawn on the one timeline, so what matters is that the page
  // has something to project and is honest about the rest.
  const all = modellableIds.map((id) => ({
    name: p.series.find((x) => x.event.id === id)!.event.name,
    a: analyzeTarget(p, id, { mode: 'forecast', horizon: 14 })!,
  }));
  const projected = all.filter((x) => x.a.forecast.length === 14);
  const unpredictable = all.filter((x) => x.a.verdict === 'no-signal');

  console.log(
    `  ${label}: ${projected.length}/${all.length} events project, ${unpredictable.length} reported unpredictable, confirmed=${mined.confirmed.length}`
  );

  // Every event now projects: a predictable one from its model, an
  // unpredictable one from its own average, clearly labelled as such.
  ok(
    `${label}: every event projects 14 days`,
    projected.length === all.length,
    `(${projected.length}/${all.length})`
  );
  ok(
    `${label}: unpredictable events project a flat average`,
    all
      .filter((x) => x.a.verdict === 'no-signal')
      .every((x) =>
        x.a.forecast.every(
          (f) => f.isBaselineOnly && Math.abs(f.value - x.a.forecast[0].value) < 1e-9
        )
      )
  );
  ok(
    `${label}: predictable events are not flagged baseline-only`,
    all
      .filter((x) => x.a.verdict === 'useful')
      .every((x) => x.a.forecast.every((f) => !f.isBaselineOnly))
  );
  ok(
    `${label}: every projection runs the full horizon`,
    projected.every((x) => x.a.forecast.length === 14)
  );
  ok(
    `${label}: at least one event beats guessing`,
    all.some((x) => x.a.verdict === 'useful' || x.a.verdict === 'weak'),
    `(${all.map((x) => x.a.verdict).join(',')})`
  );
  ok(
    `${label}: there are confirmed findings to read`,
    mined.confirmed.length >= 3,
    `(${mined.confirmed.length})`
  );
  // Counts and durations can never be negative, so neither can their bands.
  ok(
    `${label}: no projection dips below zero`,
    all.every((x) => x.a.forecast.every((f) => f.lower >= 0 && f.value >= 0)),
    `(${all
      .filter((x) => x.a.forecast.some((f) => f.lower < 0))
      .map((x) => x.name)
      .join(',')})`
  );
  ok(
    `${label}: yes/no projections stay within 0-100%`,
    all
      .filter((x) => p.series.find((y) => y.event.name === x.name)!.event.type === 'boolean')
      .every((x) => x.a.forecast.every((f) => f.lower >= 0 && f.upper <= 1))
  );
  // The demo must not be so clean that nothing is ever reported unpredictable.
  ok(
    `${label}: not everything is predictable`,
    all.some((x) => x.a.verdict !== 'useful'),
    `(${all.map((x) => x.a.verdict).join(',')})`
  );
}

console.log(failures === 0 ? '\nALL SAMPLE DATA CHECKS PASSED\n' : `\n${failures} FAILURE(S)\n`);
if (failures > 0) process.exit(1);

/**
 * Pattern miner check. The planted truths must be found; the planted
 * non-relationships must NOT be reported.
 */
import { addDays, format } from 'date-fns';
import { buildPanel } from './dataset.ts';
import { minePatterns } from './patterns.ts';
import type { Event, EventValue, EventType } from '../../types/events.ts';

let failures = 0;
function ok(label: string, cond: boolean, detail = '') {
  if (!cond) {
    failures++;
    console.log(`  FAIL ${label} ${detail}`);
  } else console.log(`  ok   ${label}${detail ? ' ' + detail : ''}`);
}
function makeRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
const rng = makeRng(777);
const gauss = () =>
  Math.sqrt(-2 * Math.log(Math.max(1e-12, rng()))) * Math.cos(2 * Math.PI * rng());

const START = new Date(2025, 0, 1);
const DAYS = 240;
const ev = (id: number, name: string, type: EventType, unit?: string): Event => ({
  id,
  name,
  type,
  unit: unit ?? null,
  color: '#3b82f6',
  icon: null,
  order: id,
  createdAt: START,
  updatedAt: START,
});
const events: Event[] = [
  ev(1, 'Hours slept', 'number', 'hours'),
  ev(2, 'Exercised', 'boolean'),
  ev(3, 'Coffees', 'number', 'cups'),
  ev(4, 'Mood', 'number', '1-10'),
  ev(5, 'Random flag', 'boolean'),
];
const values: EventValue[] = [];
let vid = 1;
const push = (eventId: number, date: string, value: string) =>
  values.push({
    id: vid++,
    eventId,
    date,
    value,
    timestamp: START,
    createdAt: START,
    updatedAt: START,
  });

for (let i = 0; i < DAYS; i++) {
  const d = addDays(START, i);
  const date = format(d, 'yyyy-MM-dd');
  const dow = d.getDay();
  const weekend = dow === 0 || dow === 6;

  // TRUTH A: weekend sleep effect, +2.5h
  const sleep = (weekend ? 9.2 : 6.7) + gauss() * 0.5;
  push(1, date, sleep.toFixed(1));

  // TRUTH B: exercise is much more likely at the weekend
  const exercised = rng() < (weekend ? 0.8 : 0.25) ? 1 : 0;
  push(2, date, exercised ? 'true' : 'false');

  // TRUTH C: mood is lifted by exercising the same day
  push(4, date, (5 + exercised * 2 + gauss() * 0.7).toFixed(1));

  // NON-TRUTH: coffee and the random flag are independent of everything
  push(3, date, String(Math.max(0, Math.round(2 + gauss() * 1.4))));
  push(5, date, rng() < 0.5 ? 'true' : 'false');
}

const panel = buildPanel(events, values, addDays(START, DAYS - 1))!;
const result = minePatterns(panel, 0.1);

console.log(`\nhypotheses tested: ${result.hypothesesTested}`);
console.log(
  `confirmed ${result.confirmed.length} · emerging ${result.emerging.length} · early ${result.early.length}  (discarded ${result.discarded})\n`
);
for (const f of result.findings.slice(0, 12)) {
  console.log(`  [${f.family}] ${f.statement}`);
  console.log(
    `      ${f.effectDisplay}  n=${f.n}  p=${f.p.toExponential(2)}  q=${f.q.toExponential(2)}  via ${f.testName}`
  );
}

const ids = result.findings.map((f) => f.id);
const statements = result.findings.map((f) => f.statement.toLowerCase());

console.log('\nplanted truths must be found');
ok(
  'runs a meaningful number of hypotheses',
  result.hypothesesTested > 25,
  `(${result.hypothesesTested})`
);
const mentions = (name: string, re: RegExp) =>
  result.findings.some((f) => f.events.some((e) => e.name === name) && re.test(f.statement));
ok(
  'TRUTH A: a weekly rhythm in sleep is found',
  mentions(
    'Hours slept',
    /weekend|Saturday|Sunday|day of the week|Monday|Tuesday|Wednesday|Thursday|Friday/i
  )
);
ok(
  'TRUTH B: a weekly rhythm in exercise is found',
  mentions(
    'Exercised',
    /weekend|Saturday|Sunday|day of the week|Monday|Tuesday|Wednesday|Thursday|Friday/i
  )
);
ok(
  'TRUTH C: exercise and mood are linked',
  result.findings.some(
    (f) => f.events.some((e) => e.name === 'Exercised') && f.events.some((e) => e.name === 'Mood')
  ),
  `(${result.findings
    .filter((f) => f.events.some((e) => e.name === 'Mood'))
    .map((f) => f.id)
    .join(',')})`
);
const sleepWeekly = result.findings.find(
  (f) =>
    f.events.some((e) => e.name === 'Hours slept') && /weekend|Saturday|Sunday/i.test(f.statement)
)!;
ok(
  'the weekly sleep effect is large',
  Math.abs(sleepWeekly.effect) > 1,
  `(${sleepWeekly.effect.toFixed(2)})`
);
ok('it carries its evidence', sleepWeekly.evidence.length >= 2);
// The planted effect is +2.0 mood points on days with exercise; whichever
// phrasing survives de-duplication must still recover that magnitude.
const moodFinding = result.findings.find(
  (f) =>
    f.id.startsWith('cooc:') &&
    f.effectKind === 'mean-difference' &&
    f.events.some((e) => e.name === 'Exercised') &&
    f.events.some((e) => e.name === 'Mood')
);
ok(
  'mood effect size is close to the planted +2.0',
  !!moodFinding && Math.abs(Math.abs(moodFinding.effect) - 2.0) < 0.4,
  `(${moodFinding?.effect.toFixed(2)})`
);
ok(
  'mood CI contains the true effect',
  !!moodFinding?.ci &&
    Math.min(Math.abs(moodFinding.ci.lo), Math.abs(moodFinding.ci.hi)) < 2.0 &&
    Math.max(Math.abs(moodFinding.ci.lo), Math.abs(moodFinding.ci.hi)) > 2.0,
  `(${moodFinding?.ci?.lo.toFixed(2)}..${moodFinding?.ci?.hi.toFixed(2)})`
);

console.log('\nplanted non-relationships must NOT be reported');
ok('no coffee<->sleep correlation', !ids.includes('corr:1-3') && !ids.includes('corr:3-1'));
ok(
  'no random-flag effect on mood is CONFIRMED',
  !result.confirmed.some((f) => f.id.startsWith('cooc:5->'))
);
ok(
  'no random-flag weekday effect is confirmed',
  !result.confirmed.some(
    (f) =>
      f.events.some((e) => e.name === 'Random flag') &&
      /weekend|day|Monday|month/i.test(f.statement)
  )
);
// The random flag may appear as a low-tier observation, which is the point of
// tiering: the user sees everything, graded. It must never be confirmed.
const flagConfirmed = result.confirmed.filter((f) =>
  f.statement.toLowerCase().includes('random flag')
);
ok(
  'random flag is never confirmed',
  flagConfirmed.length === 0,
  `(${flagConfirmed.map((f) => f.statement).join(' | ')})`
);
const flagEmerging = result.emerging.filter((f) =>
  f.statement.toLowerCase().includes('random flag')
);
ok(
  'random flag is at most emerging, never dominant',
  flagEmerging.length <= 2,
  `(${flagEmerging.length})`
);

console.log('\nevery finding is a comparison with evidence');
ok(
  'all findings carry a sample size',
  result.findings.every((f) => f.n > 0)
);
ok(
  'all findings carry evidence rows',
  result.findings.every((f) => f.evidence.length > 0)
);
ok(
  'all findings name their test',
  result.findings.every((f) => f.testName.length > 0)
);
ok(
  'confirmed tier respects the FDR threshold',
  result.confirmed.every((f) => f.q <= 0.1)
);
ok(
  'emerging tier is significant but uncorrected',
  result.emerging.every((f) => f.q > 0.1 && f.p <= 0.05)
);
ok(
  'early tier is neither',
  result.early.every((f) => f.p > 0.05)
);
ok(
  'tiers partition the findings',
  result.confirmed.length + result.emerging.length + result.early.length === result.findings.length
);
ok(
  'confirmed findings rank above early ones',
  result.findings.findIndex((f) => f.tier === 'early') === -1 ||
    result.findings.findIndex((f) => f.tier === 'early') >
      result.findings.filter((f) => f.tier === 'confirmed').length - 1
);
ok(
  'every finding reports its smallest group',
  result.findings.every((f) => f.minGroupSize >= 2)
);
ok(
  'q >= p for every finding',
  result.findings.every((f) => f.q >= f.p - 1e-12)
);
ok(
  'ranked by magnitude within a tier',
  result.confirmed.every(
    (f, i) => i === 0 || f.magnitude <= result.confirmed[i - 1].magnitude + 1e-12
  )
);
ok(
  'no finding has a zero effect',
  result.findings.every((f) => Math.abs(f.effect) > 1e-9)
);

console.log('\nFDR actually suppresses noise');
// An all-noise dataset must yield (almost) nothing after correction.
const noiseEvents = Array.from({ length: 6 }, (_, k) =>
  ev(100 + k, `Noise ${k}`, k % 2 === 0 ? 'number' : 'boolean')
);
const noiseValues: EventValue[] = [];
let nid = 1;
for (let i = 0; i < 180; i++) {
  const date = format(addDays(START, i), 'yyyy-MM-dd');
  for (const e of noiseEvents) {
    noiseValues.push({
      id: nid++,
      eventId: e.id,
      date,
      value: e.type === 'boolean' ? (rng() < 0.5 ? 'true' : 'false') : (3 + gauss() * 2).toFixed(1),
      timestamp: START,
      createdAt: START,
      updatedAt: START,
    });
  }
}
const noisePanel = buildPanel(noiseEvents, noiseValues, addDays(START, 179))!;
const noiseResult = minePatterns(noisePanel, 0.1);
console.log(
  `  pure-noise dataset: ${noiseResult.hypothesesTested} hypotheses -> confirmed ${noiseResult.confirmed.length}, emerging ${noiseResult.emerging.length}`
);
for (const f of noiseResult.confirmed)
  console.log(`    (!) CONFIRMED FROM NOISE: ${f.statement}  q=${f.q.toExponential(2)}`);
ok(
  'tests many hypotheses on noise',
  noiseResult.hypothesesTested > 30,
  `(${noiseResult.hypothesesTested})`
);
// This is the guarantee that matters: noise may surface as a low-tier
// observation, but it must never be promoted to "confirmed".
ok(
  'pure noise is never promoted to confirmed',
  noiseResult.confirmed.length === 0,
  `(${noiseResult.confirmed.length})`
);
ok(
  'noise findings are all low tier',
  noiseResult.findings.every((f) => f.tier !== 'confirmed')
);

console.log('\nSMALL DATA: 5 days must still produce observations');
// Five days: slept markedly more on the two days exercise happened.
const SLEEP = [6, 9, 6, 9, 6];
const EXERCISED = [0, 1, 0, 1, 0];
const tinyRows: EventValue[] = [];
for (let i = 0; i < 5; i++) {
  const date = format(addDays(START, i), 'yyyy-MM-dd');
  tinyRows.push({
    id: i * 2,
    eventId: 1,
    date,
    value: String(SLEEP[i]),
    timestamp: START,
    createdAt: START,
    updatedAt: START,
  });
  tinyRows.push({
    id: i * 2 + 1,
    eventId: 2,
    date,
    value: EXERCISED[i] ? 'true' : 'false',
    timestamp: START,
    createdAt: START,
    updatedAt: START,
  });
}
const tiny = buildPanel(
  [ev(1, 'Sleep', 'number', 'hours'), ev(2, 'Exercised', 'boolean')],
  tinyRows,
  addDays(START, 4)
)!;
const tinyResult = minePatterns(tiny, 0.1);
console.log(
  `  5 days x 2 events -> ${tinyResult.hypothesesTested} hypotheses, ${tinyResult.findings.length} shown`
);
for (const f of tinyResult.findings) {
  console.log(`    [${f.tier}] ${f.statement}  (n=${f.n}, smallest group ${f.minGroupSize})`);
}
ok(
  '5 days produces at least one observation',
  tinyResult.findings.length >= 1,
  `(${tinyResult.findings.length})`
);
ok(
  'it finds the sleep/exercise link',
  tinyResult.findings.some((f) => f.id === 'cooc:2->1'),
  `(${tinyResult.findings.map((f) => f.id).join(',')})`
);
// Honesty guarantee: 5 days can never be "confirmed".
ok(
  'nothing from 5 days is marked confirmed',
  tinyResult.confirmed.length === 0,
  `(${tinyResult.confirmed.length})`
);
ok(
  '5-day findings carry their tiny group sizes',
  tinyResult.findings.every((f) => f.minGroupSize >= 2 && f.minGroupSize <= 5),
  `(${tinyResult.findings.map((f) => f.minGroupSize).join(',')})`
);
// Guard against the declared-but-never-populated class of bug: a displayed
// interval must exist wherever a raw one does, and must share the effect's units.
ok(
  'every finding with an interval formats it',
  result.findings.every((f) => (f.ci === null) === (f.ciDisplay === null)),
  `(${result.findings.filter((f) => f.ci !== null && f.ciDisplay === null).length} unformatted)`
);
ok(
  'rate differences report the interval in percentage points',
  result.findings
    .filter((f) => f.effectKind === 'rate-difference' && f.ciDisplay)
    .every((f) => f.ciDisplay!.endsWith('pts'))
);
// A percentage-point effect must never sit beside a 0-1 interval.
ok(
  'no unit mismatch between effect and interval',
  result.findings
    .filter((f) => f.effectKind === 'rate-difference' && f.ci && Math.abs(f.effect) > 0.2)
    .every((f) => Math.abs(parseFloat(f.ciDisplay!)) > 1)
);

ok(
  '5-day findings still carry a confidence interval',
  tinyResult.findings.some((f) => f.ci !== null)
);
// A 1-day-vs-rest comparison has nothing to compare and must not appear.
const oneDay = buildPanel(
  [ev(1, 'Sleep', 'number'), ev(2, 'Exercised', 'boolean')],
  [
    {
      id: 1,
      eventId: 1,
      date: format(START, 'yyyy-MM-dd'),
      value: '7',
      timestamp: START,
      createdAt: START,
      updatedAt: START,
    },
    {
      id: 2,
      eventId: 2,
      date: format(START, 'yyyy-MM-dd'),
      value: 'true',
      timestamp: START,
      createdAt: START,
      updatedAt: START,
    },
  ],
  START
)!;
ok('a single day yields nothing', minePatterns(oneDay, 0.1).findings.length === 0);

console.log(failures === 0 ? '\nALL PATTERN CHECKS PASSED\n' : `\n${failures} FAILURE(S)\n`);
if (failures > 0) process.exit(1);

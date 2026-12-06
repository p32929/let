import { format, subDays, getDate, getDay } from 'date-fns';

/**
 * The sample-data simulation.
 *
 * Kept free of any database import so the same code can be replayed in checks
 * without a SQLite runtime. The previous arrangement forced the check to carry
 * a hand-copied duplicate of this generator, which had to be kept in sync by
 * hand and twice was not.
 *
 * This is a simulated life, not noise with a seed. The shape of an ordinary
 * working month is written in explicitly: a commute on office days, a payday at
 * the end of the month, a weekend that changes almost everything, a Monday that
 * is worse than it should be, a short illness, and a gym habit that slowly
 * takes hold.
 */

const DAYS = 90;
/** Salary lands on the 28th; the days after it feel different. */
const PAYDAY = 28;

function makeRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));

const SAMPLE_EVENTS = [
  { name: 'Sleep', type: 'number' as const, unit: 'hours', color: '#3b82f6' },
  { name: 'Slept well', type: 'boolean' as const, color: '#8b5cf6' },
  { name: 'Exercised', type: 'boolean' as const, color: '#22c55e' },
  { name: 'Mood', type: 'number' as const, unit: 'out of 10', color: '#f59e0b' },
  { name: 'Coffees', type: 'number' as const, unit: 'cups', color: '#f97316' },
  { name: 'Alcohol', type: 'number' as const, unit: 'drinks', color: '#ef4444' },
  { name: 'Screen time', type: 'number' as const, unit: 'hours', color: '#0ea5e9' },
  { name: 'Ate out', type: 'boolean' as const, color: '#ec4899' },
  { name: 'Worked from', type: 'string' as const, color: '#14b8a6' },
];

/**
 * The simulation itself, kept separate so it can be replayed in checks without
 * touching the database.
 *
 * `ids` must be in the order of SAMPLE_EVENTS.
 */
export function generateSampleRows(
  today: Date,
  ids: number[]
): Array<{ eventId: number; date: string; value: string }> {
  const [iSleep, iSleptWell, iExercised, iMood, iCoffee, iAlcohol, iScreen, iAteOut, iWorkedFrom] =
    ids;

  const rng = makeRng(20260101);
  const gauss = () => {
    const u = Math.max(1e-9, rng());
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
  };

  const rows: Array<{ eventId: number; date: string; value: string }> = [];

  // Yesterday's evening carries into tonight's sleep.
  let alcoholPrev = 0;
  let screenPrev = 3;

  // One bout of illness, somewhere in the middle, lasting four days. Real
  // tracking histories have stretches like this and they are what makes a
  // "trend" look different from a "dip".
  const illnessStart = 44;
  const illnessDays = 4;

  for (let i = DAYS - 1; i >= 0; i--) {
    const dayDate = subDays(today, i);
    const date = format(dayDate, 'yyyy-MM-dd');
    const dow = getDay(dayDate);
    const dom = getDate(dayDate);
    const dayNumber = DAYS - 1 - i;

    const weekend = dow === 0 || dow === 6;
    const monday = dow === 1;
    const friday = dow === 5;
    const ill = dayNumber >= illnessStart && dayNumber < illnessStart + illnessDays;

    // Payday is the 28th. The flush window runs to the 3rd of the next month.
    const justPaid = dom >= PAYDAY || dom <= 3;
    // The week before payday is the thin one.
    const skint = dom >= 20 && dom < PAYDAY;

    // The gym habit builds over the three months.
    const habit = dayNumber / (DAYS - 1);

    // Missed days: more likely while ill, never in the last few days so the
    // home screen always has something on it.
    const missChance = ill ? 0.3 : 0.06;
    if (i > 3 && rng() < missChance) {
      alcoholPrev = 0;
      screenPrev = 3;
      continue;
    }

    // --- where the day was spent ----------------------------------------
    // A normal hybrid week: in the office midweek, at home Monday and Friday.
    let workedFrom: string;
    if (weekend) workedFrom = 'off';
    else if (ill) workedFrom = 'off';
    else if (dow === 2 || dow === 3) workedFrom = rng() < 0.85 ? 'office' : 'home';
    else if (dow === 4) workedFrom = rng() < 0.6 ? 'office' : 'home';
    else workedFrom = rng() < 0.2 ? 'office' : 'home';
    const inOffice = workedFrom === 'office';

    // --- the night that just ended ---------------------------------------
    // The commute costs sleep; drinking last night costs more; illness adds it.
    const sleepRaw =
      7.3 +
      (weekend ? 1.4 : 0) -
      (inOffice ? 0.5 : 0) -
      0.55 * alcoholPrev -
      0.15 * Math.max(0, screenPrev - 3.5) +
      (ill ? 1.1 : 0) +
      gauss() * 0.5;
    const sleep = Math.round(clamp(sleepRaw, 4, 11));

    const sleptWell =
      rng() < sigmoid(1.4 * (sleep - 7.2) - 0.6 * alcoholPrev - (ill ? 1.4 : 0) + 0.2) ? 1 : 0;

    // --- the day ----------------------------------------------------------
    // Coffee is a workday habit, topped up after a bad night and in the office.
    const coffees = Math.round(
      clamp(
        (weekend ? 1.2 : 2.3) +
          (sleptWell ? 0 : 1.0) +
          (inOffice ? 0.8 : 0) -
          (ill ? 1.5 : 0) +
          gauss() * 0.55,
        0,
        6
      )
    );

    // Exercise: easier after a good night and at weekends, and it builds.
    const exercised =
      !ill &&
      rng() <
        sigmoid(-0.9 + 1.1 * sleptWell + (weekend ? 0.7 : 0) - (friday ? 0.4 : 0) + 1.2 * habit)
        ? 1
        : 0;

    // Eating out follows money: common just after payday, rare in the thin week.
    const ateOut =
      !ill && rng() < sigmoid(-1.5 + (justPaid ? 1.8 : 0) - (skint ? 1.0 : 0) + (weekend ? 0.9 : 0))
        ? 1
        : 0;

    // Drinks: Friday and the weekend, and a little more when flush.
    const drinkBase = (weekend || friday ? 1.4 : 0.15) + (justPaid ? 0.35 : 0) + (ateOut ? 0.5 : 0);
    const alcohol = ill ? 0 : Math.round(clamp(drinkBase + gauss() * 0.7, 0, 4));

    // Screens fill the time that is not spent out or at the gym.
    const screen = Math.round(
      clamp(
        2.6 +
          (weekend ? 1.3 : 0) +
          (workedFrom === 'home' ? 0.9 : 0) +
          (ill ? 2.2 : 0) -
          (exercised ? 0.7 : 0) -
          (ateOut ? 0.8 : 0) +
          gauss() * 0.8,
        1,
        10
      )
    );

    // Mood gathers all of it up, with a genuine Monday penalty.
    const mood = Math.round(
      clamp(
        5.5 +
          1.2 * sleptWell +
          0.9 * exercised +
          (weekend ? 0.6 : 0) -
          (monday ? 0.7 : 0) +
          (justPaid ? 0.4 : 0) -
          (skint ? 0.3 : 0) +
          (ateOut ? 0.4 : 0) -
          (ill ? 2.2 : 0) -
          0.25 * alcohol -
          0.15 * (screen - 3.5) +
          gauss() * 0.65,
        1,
        10
      )
    );

    rows.push(
      { eventId: iSleep, date, value: String(sleep) },
      { eventId: iSleptWell, date, value: sleptWell ? 'true' : 'false' },
      { eventId: iExercised, date, value: exercised ? 'true' : 'false' },
      { eventId: iMood, date, value: String(mood) },
      { eventId: iCoffee, date, value: String(coffees) },
      { eventId: iAlcohol, date, value: String(alcohol) },
      { eventId: iScreen, date, value: String(screen) },
      { eventId: iAteOut, date, value: ateOut ? 'true' : 'false' },
      { eventId: iWorkedFrom, date, value: workedFrom }
    );

    alcoholPrev = alcohol;
    screenPrev = screen;
  }

  return rows;
}

/** Shown in the confirmation dialog so the numbers never drift from reality. */
export const SAMPLE_DATA_SUMMARY = {
  events: SAMPLE_EVENTS.length,
  days: DAYS,
  names: SAMPLE_EVENTS.map((e) => e.name),
};

export { SAMPLE_EVENTS };

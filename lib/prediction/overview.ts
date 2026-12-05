import type { Panel } from './dataset';

/**
 * Headline numbers for the insights page.
 *
 * The per-event summary helpers that used to live here were built for a
 * separate Overview tab; with one timeline carrying every event, the chart and
 * the day readout say the same things more directly, so they are gone rather
 * than left to rot.
 */

/** Consecutive days, ending at the last active day, with any entry at all. */
export function trackingStreak(panel: Panel): number {
  let streak = 0;
  for (let i = panel.activeDays.length - 1; i >= 0; i--) {
    if (panel.activeDays[i]) streak++;
    else if (streak > 0) break;
  }
  return streak;
}

/**
 * Which event the Forecast tab should open on.
 *
 * Opening on whatever happens to be first in the user's list is arbitrary, and
 * lands on "not predictable yet" often enough to look broken. The mining pass
 * already knows which events carry real relationships and costs milliseconds,
 * so the strongest-evidence event is chosen instead: the one the app actually
 * has something to say about.
 */
export function suggestForecastTarget(
  findings: { tier: string; events: { id: number }[] }[],
  modellableIds: number[]
): number | null {
  if (modellableIds.length === 0) return null;

  const weight = (tier: string) => (tier === 'confirmed' ? 3 : tier === 'emerging' ? 2 : 1);
  const score = new Map<number, number>();
  for (const f of findings) {
    for (const e of f.events) {
      if (!modellableIds.includes(e.id)) continue;
      score.set(e.id, (score.get(e.id) ?? 0) + weight(f.tier));
    }
  }

  let best = modellableIds[0];
  let bestScore = -1;
  for (const id of modellableIds) {
    const s = score.get(id) ?? 0;
    if (s > bestScore) {
      bestScore = s;
      best = id;
    }
  }
  return best;
}

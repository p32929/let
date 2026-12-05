/**
 * Public surface of the prediction engine.
 *
 * Screens should only need `loadPanel` plus `analyzeTarget` / `minePatterns`.
 */
import { getEvents, getObservedValues } from '@/db/operations/events';
import { format, subDays } from 'date-fns';
import { buildPanel, type Panel, type GapPolicy } from './dataset';

export { buildPanel, futureDates, type Panel, type EventSeries, type GapPolicy } from './dataset';
export {
  analyzeTarget,
  rankPredictability,
  MIN_OBSERVED_DAYS,
  DEFAULT_OPTIONS,
  type TargetAnalysis,
  type PredictionPoint,
  type BacktestPoint,
  type Driver,
  type Verdict,
  type PredictionMode,
  type EngineOptions,
} from './engine';
export { minePatterns, type Finding, type MiningResult, type FindingFamily } from './patterns';
export { DAY_NAMES, DAY_SHORT, type FeatureGroup } from './features';

/** How far back to load. Two years is far more than any model needs. */
const LOOKBACK_DAYS = 730;

/**
 * Load everything the engine needs. Reads only recorded values , never the
 * default-filled variant , so that gaps stay gaps.
 */
export async function loadPanel(
  gapPolicy: GapPolicy = 'active-days-are-no',
  now: Date = new Date()
): Promise<Panel | null> {
  const events = await getEvents();
  if (events.length === 0) return null;

  const values = await getObservedValues(
    format(subDays(now, LOOKBACK_DAYS), 'yyyy-MM-dd'),
    format(now, 'yyyy-MM-dd')
  );
  if (values.length === 0) return null;

  return buildPanel(events, values, now, gapPolicy);
}

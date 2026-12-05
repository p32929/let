import * as React from 'react';
import { View, ScrollView, Dimensions, InteractionManager } from 'react-native';
import { Stack, router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { format, parseISO } from 'date-fns';
import {
  CheckCircle2Icon,
  AlertTriangleIcon,
  XCircleIcon,
  InfoIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ChevronLeftIcon,
  FlaskConicalIcon,
  CopyIcon,
  ArrowUpIcon,
  ArrowDownIcon,
  RotateCcwIcon,
} from 'lucide-react-native';
import * as Clipboard from 'expo-clipboard';
import { Icon } from '@/components/ui/icon';
import { useEventsStore } from '@/lib/stores/events-store';
import { T, Surface, Tap, Empty, Rule, useTheme, radius, space } from '@/lib/design/primitives';
import { tint } from '@/lib/design/tokens';
import { MultiTimeline, type SeriesInput } from '@/components/charts/multi-timeline';
import { DriverBars } from '@/components/charts/driver-bars';
import { FindingCard } from '@/components/findings/finding-card';
import { logError } from '@/lib/error-tracker';
import {
  loadPanel,
  analyzeTarget,
  futureDates,
  MIN_OBSERVED_DAYS,
  type Panel,
  type TargetAnalysis,
  type Verdict,
} from '@/lib/prediction';
import {
  minePatterns,
  type MiningResult,
  type EvidenceTier,
  TIER_BLURB,
} from '@/lib/prediction/patterns';
import { trackingStreak } from '@/lib/prediction/overview';

/** Days of history drawn behind the projection. */
const HISTORY_DAYS = 45;
const HORIZON = 14;

/**
 * Everything the app has worked out, on one page.
 *
 * It was three screens, then three tabs, and both made the same mistake:
 * answering "how am I doing" meant choosing a view first, and choosing an event
 * meant losing your place. There is one timeline carrying every habit, and
 * everything below it explains that timeline. Nothing here navigates, so the
 * back button always means "leave insights", which is the only thing it can
 * sensibly mean.
 */
export default function InsightsScreen() {
  const { events } = useEventsStore();
  const { c, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const screenWidth = Dimensions.get('window').width;

  const [panel, setPanel] = React.useState<Panel | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [analyses, setAnalyses] = React.useState<Map<number, TargetAnalysis>>(new Map());
  const [pending, setPending] = React.useState(0);
  const [mining, setMining] = React.useState<MiningResult | null>(null);
  const [hidden, setHidden] = React.useState<Set<number>>(new Set());
  const [selected, setSelected] = React.useState<number | null>(null);
  const [expanded, setExpanded] = React.useState<number | null>(null);
  const [filter, setFilter] = React.useState<'all' | EvidenceTier>('all');
  const [showAllFindings, setShowAllFindings] = React.useState(false);
  const [copied, setCopied] = React.useState(false);

  const modellable = React.useMemo(
    () => events.filter((e) => e.type === 'number' || e.type === 'boolean'),
    [events]
  );

  // Opened directly (a link or a refreshed tab): load the events first instead
  // of navigating away before the app is ready.
  const { loadEvents } = useEventsStore();
  const triedLoad = React.useRef(false);
  React.useEffect(() => {
    if (events.length === 0 && !triedLoad.current) {
      triedLoad.current = true;
      void loadEvents();
    }
  }, [events.length]);

  // Nine lines at once is a tangle: start with the first three events that have
  // answers (an empty one draws no line), the rest are one tap away on the chips.
  const seededHidden = React.useRef(false);
  React.useEffect(() => {
    if (seededHidden.current || events.length === 0 || !panel) return;
    seededHidden.current = true;
    const answered = new Set(panel.series.filter((s) => s.observedCount > 0).map((s) => s.event.id));
    const shown = new Set([...new Set([...events.filter((e) => answered.has(e.id)), ...events])].slice(0, 3).map((e) => e.id));
    if (events.length > 3) setHidden(new Set(events.filter((e) => !shown.has(e.id)).map((e) => e.id)));
  }, [events, panel]);

  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setLoading(true);
        const p = await loadPanel();
        if (!cancelled) setPanel(p);
      } catch (e) {
        await logError(e, { action: 'Load insights panel', component: 'InsightsScreen' });
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [events]);

  // Mining is milliseconds; it feeds the findings list below the chart.
  React.useEffect(() => {
    if (!panel) return;
    const task = InteractionManager.runAfterInteractions(() => {
      try {
        setMining(minePatterns(panel, 0.1));
      } catch (e) {
        logError(e, { action: 'Mine patterns', component: 'InsightsScreen' });
      }
    });
    return () => {
      task.cancel?.();
    };
  }, [panel]);

  // Fitting every event takes a second or two in total, so they are computed
  // one at a time with a yield between each. The chart fills in progressively
  // instead of the screen freezing until all of them are done.
  React.useEffect(() => {
    if (!panel || modellable.length === 0) return;
    let cancelled = false;
    setAnalyses(new Map());
    setPending(modellable.length);

    const queue = [...modellable];
    const step = () => {
      if (cancelled) return;
      const next = queue.shift();
      if (!next) {
        setPending(0);
        return;
      }
      try {
        const a = analyzeTarget(panel, next.id, { mode: 'forecast', horizon: HORIZON });
        if (cancelled) return;
        if (a) setAnalyses((prev) => new Map(prev).set(next.id, a));
      } catch (e) {
        logError(e, { action: 'Analyze target', component: 'InsightsScreen' });
      }
      setPending(queue.length);
      InteractionManager.runAfterInteractions(step);
    };
    const task = InteractionManager.runAfterInteractions(step);
    return () => {
      cancelled = true;
      task.cancel?.();
    };
  }, [panel, modellable]);

  // --- the shared time axis -------------------------------------------------
  const axis = React.useMemo(() => {
    if (!panel) return { dates: [] as string[], firstFutureIndex: 0, startIndex: 0 };
    const startIndex = Math.max(0, panel.dates.length - HISTORY_DAYS);
    const past = panel.dates.slice(startIndex);
    const future = futureDates(panel, HORIZON);
    return { dates: [...past, ...future], firstFutureIndex: past.length, startIndex };
  }, [panel]);

  const series: SeriesInput[] = React.useMemo(() => {
    if (!panel) return [];
    return panel.series.map((s) => {
      const a = analyses.get(s.event.id);
      const n = axis.dates.length;
      const actual: (number | null)[] = new Array(n).fill(null);
      const forecast: (number | null)[] = new Array(n).fill(null);
      const lower: (number | null)[] = new Array(n).fill(null);
      const upper: (number | null)[] = new Array(n).fill(null);
      const text: (string | null)[] = new Array(n).fill(null);

      for (let i = 0; i < axis.firstFutureIndex; i++) {
        const pi = axis.startIndex + i;
        if (!s.observed[pi]) continue;
        actual[i] = s.values[pi];
        text[i] = s.rawValues[pi];
      }
      if (a) {
        for (const f of a.forecast) {
          const idx = axis.dates.indexOf(f.date);
          if (idx < 0) continue;
          forecast[idx] = f.value;
          lower[idx] = f.lower;
          upper[idx] = f.upper;
        }
      }
      return {
        event: s.event,
        actual,
        forecast,
        lower,
        upper,
        isProbability: s.event.type === 'boolean',
        text,
      };
    });
  }, [panel, analyses, axis]);

  // Default the readout to tomorrow, the day people actually came to see.
  const readoutIndex =
    selected ?? (axis.firstFutureIndex < axis.dates.length ? axis.firstFutureIndex : null);
  const isFuture = readoutIndex !== null && readoutIndex >= axis.firstFutureIndex;

  /**
   * Each event's long-run average and spread, so a day's value can be marked
   * as unusually high or low. A bare number answers "what", not "is that a
   * lot", which is the question someone opening this page actually has.
   */
  const norms = React.useMemo(() => {
    const map = new Map<number, { mean: number; sd: number }>();
    if (!panel) return map;
    for (const s of panel.series) {
      const vals: number[] = [];
      for (let i = 0; i < s.values.length; i++) {
        if (s.observed[i] && s.values[i] !== null) vals.push(s.values[i] as number);
      }
      if (vals.length < 5) continue;
      const m = vals.reduce((a, b) => a + b, 0) / vals.length;
      const sd = Math.sqrt(
        vals.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, vals.length - 1)
      );
      map.set(s.event.id, { mean: m, sd });
    }
    return map;
  }, [panel]);

  /** How far from usual a value sits, in standard deviations. */
  const unusualness = (eventId: number, v: number | null) => {
    if (v === null) return 0;
    const n = norms.get(eventId);
    if (!n || n.sd < 1e-9) return 0;
    return (v - n.mean) / n.sd;
  };

  const stepDay = (delta: number) => {
    if (axis.dates.length === 0) return;
    const base = readoutIndex ?? axis.firstFutureIndex;
    setSelected(Math.max(0, Math.min(axis.dates.length - 1, base + delta)));
  };

  const fmtVal = (s: SeriesInput, v: number, projected = true) => {
    if (s.isProbability) return projected ? `${Math.round(v * 100)}%` : v >= 0.5 ? 'yes' : 'no';
    return Number.isInteger(v) ? String(v) : v.toFixed(1);
  };

  const toggle = (id: number) =>
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const copyFindings = async () => {
    if (!mining || mining.findings.length === 0) return;
    const text = mining.findings
      .map(
        (f, i) =>
          `${i + 1}. [${f.tier.toUpperCase()}] ${f.statement}\n` +
          `   ${f.effectDisplay}${f.ciDisplay ? ` (95% CI ${f.ciDisplay})` : ''}\n` +
          `   ${f.n} days, smallest group ${f.minGroupSize}. ${f.testName}.\n` +
          `   p = ${f.p.toExponential(2)}, q = ${f.q.toExponential(2)} after correcting for ${mining.hypothesesTested} comparisons`
      )
      .join('\n\n');
    await Clipboard.setStringAsync(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const shownFindings = React.useMemo(() => {
    if (!mining) return [];
    const list =
      filter === 'all' ? mining.findings : mining.findings.filter((f) => f.tier === filter);
    return showAllFindings ? list : list.slice(0, 5);
  }, [mining, filter, showAllFindings]);

  return (
    <>
      <Stack.Screen
        options={{
          title: 'Insights',
          headerRight: () =>
            mining && mining.findings.length > 0 ? (
              <Tap
                onPress={copyFindings}
                style={{ paddingHorizontal: space.md, paddingVertical: space.sm }}>
                <Icon as={CopyIcon} size={19} color={c.text} />
              </Tap>
            ) : null,
        }}
      />

      <ScrollView
        style={{ flex: 1, backgroundColor: c.bg }}
        contentContainerStyle={{ padding: space.lg, paddingBottom: insets.bottom + 48 }}
        showsVerticalScrollIndicator={false}>
        {loading ? (
          <Skeleton />
        ) : !panel ? (
          <Empty
            title="Nothing to analyse yet"
            body={`Record a few days and this page fills in. Projections start at ${MIN_OBSERVED_DAYS} days; findings appear sooner.`}
          />
        ) : (
          <>
            {/* ---- the one chart ------------------------------------------ */}
            <Surface style={{ marginBottom: space.md }}>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'baseline',
                  justifyContent: 'space-between',
                  marginBottom: space.md,
                }}>
                <T variant="title">Your timeline</T>
                <T variant="caption" tone="faint" mono>
                  {trackingStreak(panel)}d streak
                </T>
              </View>
              <MultiTimeline
                dates={axis.dates}
                firstFutureIndex={axis.firstFutureIndex}
                series={series}
                hidden={hidden}
                onToggle={toggle}
                selected={selected}
                onSelect={setSelected}
                width={screenWidth - space.lg * 4 - 2}
              />
              {pending > 0 ? (
                <T variant="micro" tone="faint" style={{ marginTop: space.sm }}>
                  Projecting… {modellable.length - pending} of {modellable.length} done
                </T>
              ) : null}
            </Surface>

            {/* ---- the selected day, in real units ------------------------- */}
            {readoutIndex !== null ? (
              <Surface style={{ marginBottom: space.md }} padded={false}>
                <View style={{ padding: space.lg, paddingBottom: space.md }}>
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: space.sm,
                    }}>
                    {/* Stepping a day at a time is far easier than hitting a
                        1-pixel column, especially on a phone. */}
                    <Tap
                      onPress={() => stepDay(-1)}
                      disabled={readoutIndex === 0}
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: radius.pill,
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: c.surfaceAlt,
                      }}>
                      <Icon as={ChevronLeftIcon} size={16} color={c.text} />
                    </Tap>

                    <View style={{ flex: 1, alignItems: 'center' }}>
                      <T variant="heading">
                        {format(parseISO(axis.dates[readoutIndex]), 'EEEE d MMM')}
                      </T>
                      <T variant="micro" tone={isFuture ? 'accent' : 'faint'} uppercase>
                        {readoutIndex === axis.firstFutureIndex
                          ? 'Tomorrow, projected'
                          : isFuture
                            ? 'Projected'
                            : 'Recorded'}
                      </T>
                    </View>

                    <Tap
                      onPress={() => stepDay(1)}
                      disabled={readoutIndex === axis.dates.length - 1}
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: radius.pill,
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: c.surfaceAlt,
                      }}>
                      <Icon as={ChevronRightIcon} size={16} color={c.text} />
                    </Tap>
                  </View>

                  {selected !== null && selected !== axis.firstFutureIndex ? (
                    <Tap
                      onPress={() => setSelected(null)}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 6,
                        marginTop: space.md,
                      }}>
                      <Icon as={RotateCcwIcon} size={12} color={c.textFaint} />
                      <T variant="caption" tone="faint">
                        Back to tomorrow
                      </T>
                    </Tap>
                  ) : (
                    <T
                      variant="caption"
                      tone="faint"
                      style={{ marginTop: space.sm, textAlign: 'center' }}>
                      Step with the arrows, or touch the chart for any day.
                    </T>
                  )}
                </View>

                {series.map((s, si) => {
                  const a = analyses.get(s.event.id);
                  const v = isFuture ? s.forecast[readoutIndex] : s.actual[readoutIndex];
                  const open = expanded === s.event.id;
                  const canExplain =
                    isFuture &&
                    a !== undefined &&
                    a.forecast.length > 0 &&
                    a.verdict !== 'no-signal';
                  const point = canExplain
                    ? a!.forecast.find((f) => f.date === axis.dates[readoutIndex])
                    : undefined;

                  return (
                    <View key={s.event.id}>
                      {si > 0 ? <Rule inset={space.lg} /> : null}
                      <Tap
                        onPress={
                          canExplain ? () => setExpanded(open ? null : s.event.id) : undefined
                        }
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          paddingHorizontal: space.lg,
                          paddingVertical: space.md,
                          gap: space.md,
                        }}>
                        <View
                          style={{
                            width: 3,
                            height: 26,
                            borderRadius: 2,
                            backgroundColor: s.event.color,
                          }}
                        />
                        <View style={{ flex: 1 }}>
                          <T variant="body" numberOfLines={1}>
                            {s.event.name}
                          </T>
                          {/* How far a projection can be trusted is only
                              relevant when a projection is what is on screen. */}
                          {isFuture && a ? (
                            <VerdictHint verdict={a.verdict} metrics={a.metrics} />
                          ) : null}
                        </View>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          {/* A number alone answers "what", not "is that a lot".
                              The arrow appears only when the day sits a clear
                              distance from this event's usual level. */}
                          {(() => {
                            const z = unusualness(s.event.id, v);
                            if (Math.abs(z) < 0.9) return null;
                            return (
                              <Icon
                                as={z > 0 ? ArrowUpIcon : ArrowDownIcon}
                                size={13}
                                color={z > 0 ? c.positive : c.negative}
                              />
                            );
                          })()}
                          <View style={{ alignItems: 'flex-end' }}>
                            <T variant="heading" mono tone={v === null ? 'faint' : 'default'}>
                              {v === null
                                ? (s.text?.[readoutIndex] ?? '-')
                                : fmtVal(s, v, isFuture)}
                            </T>
                            {point ? (
                              <T variant="micro" tone="faint" mono>
                                {fmtVal(s, point.lower)}-{fmtVal(s, point.upper)}
                              </T>
                            ) : null}
                          </View>
                        </View>
                        {canExplain ? (
                          <Icon
                            as={open ? ChevronDownIcon : ChevronRightIcon}
                            size={15}
                            color={c.textFaint}
                          />
                        ) : (
                          <View style={{ width: 15 }} />
                        )}
                      </Tap>

                      {open && point ? (
                        <View
                          style={{
                            paddingHorizontal: space.lg,
                            paddingBottom: space.lg,
                            backgroundColor: c.surfaceAlt,
                            paddingTop: space.md,
                          }}>
                          <T
                            variant="caption"
                            tone="muted"
                            style={{ marginBottom: space.lg, lineHeight: 19 }}>
                            Your long-run average is{' '}
                            <T variant="caption" mono>
                              {fmtVal(s, point.baseline)}
                            </T>
                            . Each bar is that input's share of the gap between it and this day;
                            they add up to the whole gap exactly.
                          </T>
                          <DriverBars drivers={point.drivers} isDark={isDark} limit={5} />
                          {a?.metrics ? (
                            <T
                              variant="micro"
                              tone="faint"
                              style={{ marginTop: space.lg, lineHeight: 15 }}>
                              Checked on {a.metrics.n} days the model never saw:{' '}
                              {(a.metrics.skill * 100).toFixed(0)}% better than guessing your
                              average.
                            </T>
                          ) : null}
                        </View>
                      ) : null}
                    </View>
                  );
                })}
              </Surface>
            ) : null}

            {/* ---- what the data says -------------------------------------- */}
            {mining && mining.findings.length > 0 ? (
              <>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'baseline',
                    justifyContent: 'space-between',
                    marginBottom: space.md,
                    marginTop: space.sm,
                  }}>
                  <T variant="title">What this says</T>
                  <T variant="caption" tone="faint" mono>
                    {mining.hypothesesTested} checked
                  </T>
                </View>

                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: space.sm, paddingBottom: space.lg }}>
                  {[
                    { value: 'all' as const, label: 'All', n: mining.findings.length },
                    { value: 'confirmed' as const, label: 'Confirmed', n: mining.confirmed.length },
                    { value: 'emerging' as const, label: 'Emerging', n: mining.emerging.length },
                    { value: 'early' as const, label: 'Early', n: mining.early.length },
                  ].map((t) => {
                    const active = filter === t.value;
                    return (
                      <Tap
                        key={t.value}
                        onPress={() => {
                          setFilter(t.value);
                          setShowAllFindings(false);
                        }}
                        disabled={t.n === 0}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: space.sm,
                          paddingHorizontal: space.md,
                          paddingVertical: space.sm,
                          borderRadius: radius.pill,
                          backgroundColor: active ? c.inverse : c.surface,
                          borderWidth: 1,
                          borderColor: active ? c.inverse : c.line,
                        }}>
                        <T
                          variant="caption"
                          tone={active ? 'inverse' : 'default'}
                          style={{ fontWeight: '600' }}>
                          {t.label}
                        </T>
                        <T variant="caption" mono tone={active ? 'inverse' : 'faint'}>
                          {t.n}
                        </T>
                      </Tap>
                    );
                  })}
                </ScrollView>

                {filter !== 'all' ? (
                  <View
                    style={{
                      backgroundColor: c.surfaceAlt,
                      borderRadius: radius.control,
                      padding: space.md,
                      marginBottom: space.lg,
                    }}>
                    <T variant="caption" tone="muted" style={{ lineHeight: 19 }}>
                      {TIER_BLURB[filter]}
                    </T>
                  </View>
                ) : null}

                {shownFindings.map((f) => (
                  <FindingCard key={f.id} finding={f} />
                ))}

                {!showAllFindings &&
                (filter === 'all' ? mining.findings.length : shownFindings.length) > 5 ? (
                  <Tap
                    onPress={() => setShowAllFindings(true)}
                    style={{
                      alignItems: 'center',
                      paddingVertical: space.lg,
                      borderRadius: radius.surface,
                      borderWidth: 1,
                      borderColor: c.line,
                      backgroundColor: c.surface,
                    }}>
                    <T variant="bodyStrong">Show all findings</T>
                  </Tap>
                ) : null}

                <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.xl }}>
                  <Icon
                    as={FlaskConicalIcon}
                    size={14}
                    color={c.textFaint}
                    style={{ marginTop: 2 }}
                  />
                  <T variant="caption" tone="faint" style={{ flex: 1, lineHeight: 18 }}>
                    Confirmed findings survived Benjamini-Hochberg correction across all{' '}
                    {mining.hypothesesTested} comparisons, so at most 10% of them are expected to be
                    false. Lower tiers have not cleared that bar and are shown as observations.
                  </T>
                </View>
              </>
            ) : mining ? (
              <Empty
                title="No patterns yet"
                body={`${mining.hypothesesTested} relationships were checked across ${mining.daysOfData} days and none showed a difference worth naming. Most take a week or two to surface.`}
              />
            ) : null}
          </>
        )}

        {copied ? (
          <View
            style={{
              position: 'absolute',
              bottom: insets.bottom + 24,
              alignSelf: 'center',
              backgroundColor: c.inverse,
              paddingHorizontal: space.lg,
              paddingVertical: space.md,
              borderRadius: radius.pill,
            }}>
            <T variant="caption" tone="inverse">
              Copied with the statistics
            </T>
          </View>
        ) : null}
      </ScrollView>
    </>
  );
}

const VERDICT_TEXT: Record<Verdict, string> = {
  useful: 'reliable',
  weak: 'rough guide',
  early: 'unvalidated',
  'no-signal': 'no pattern found, showing your average',
  'insufficient-data': 'too little data',
};

/** One quiet line saying how much this event's projection can be trusted. */
function VerdictHint({
  verdict,
  metrics,
}: {
  verdict: Verdict;
  metrics: TargetAnalysis['metrics'];
}) {
  const { c } = useTheme();
  const tone =
    verdict === 'useful'
      ? c.positive
      : verdict === 'weak' || verdict === 'early'
        ? c.caution
        : c.textFaint;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 2 }}>
      <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: tone }} />
      <T variant="micro" tone="faint">
        {VERDICT_TEXT[verdict]}
        {metrics && verdict !== 'no-signal' && verdict !== 'insufficient-data'
          ? ` · ${(metrics.skill * 100).toFixed(0)}% better than guessing`
          : ''}
      </T>
    </View>
  );
}

function Skeleton() {
  const { c } = useTheme();
  const Block = ({ h }: { h: number }) => (
    <View
      style={{
        height: h,
        borderRadius: radius.surface,
        backgroundColor: c.surface,
        borderWidth: 1,
        borderColor: c.line,
      }}
    />
  );
  return (
    <View style={{ gap: space.md }}>
      <Block h={330} />
      <Block h={260} />
      <Block h={180} />
    </View>
  );
}

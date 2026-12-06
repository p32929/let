import * as React from 'react';
import { View, ScrollView, Dimensions, InteractionManager } from 'react-native';
import { Stack, router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FlaskConicalIcon, CopyIcon, ChevronRightIcon } from 'lucide-react-native';
import * as Clipboard from 'expo-clipboard';
import { Icon } from '@/components/ui/icon';
import { useEventsStore } from '@/lib/stores/events-store';
import { T, Surface, Tap, Empty, useTheme, radius, space } from '@/lib/design/primitives';
import { tint } from '@/lib/design/tokens';
import { EventChart } from '@/components/charts/event-chart';
import { FindingCard } from '@/components/findings/finding-card';
import { logError } from '@/lib/error-tracker';
import { loadPanel, MIN_OBSERVED_DAYS, type Panel } from '@/lib/prediction';
import {
  minePatterns,
  type MiningResult,
  type EvidenceTier,
  TIER_BLURB,
} from '@/lib/prediction/patterns';
import { trackingStreak } from '@/lib/prediction/overview';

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
  const [mining, setMining] = React.useState<MiningResult | null>(null);
  const [chosen, setChosen] = React.useState<number | null>(null);
  const [filter, setFilter] = React.useState<'all' | EvidenceTier>('all');
  const [showAllFindings, setShowAllFindings] = React.useState(false);
  const [copied, setCopied] = React.useState(false);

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

  // Events with answers first; the chosen one defaults to the first of those.
  const charted = React.useMemo(() => {
    if (!panel) return [];
    const list = panel.series.filter((x) => x.observedCount > 0);
    return list;
  }, [panel]);
  const current = charted.find((x) => x.event.id === chosen) ?? charted[0];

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
        contentContainerStyle={{
          padding: space.lg,
          paddingBottom: insets.bottom + 48,
          maxWidth: 760,
          width: '100%',
          alignSelf: 'center',
        }}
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
            {/* ---- one event at a time, in its own units ------------------- */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: space.sm, paddingBottom: space.md }}>
              {charted.map((x) => {
                const active = current?.event.id === x.event.id;
                return (
                  <Tap
                    key={x.event.id}
                    onPress={() => setChosen(x.event.id)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 8,
                      height: 40,
                      paddingHorizontal: space.md + 2,
                      borderRadius: radius.pill,
                      backgroundColor: active ? x.event.color : tint(x.event.color, isDark ? 0.25 : 0.14, isDark),
                    }}>
                    {!active ? (
                      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: x.event.color }} />
                    ) : null}
                    <T variant="bodyStrong" style={{ color: active ? '#FFFFFF' : c.text }}>
                      {x.event.name}
                    </T>
                  </Tap>
                );
              })}
            </ScrollView>

            {current ? (
              <Surface style={{ marginBottom: space.md }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: space.md }}>
                  <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: current.event.color }} />
                  <T variant="title" style={{ flex: 1 }} numberOfLines={1}>
                    {current.event.name}
                  </T>
                  <T variant="caption" tone="faint">
                    {trackingStreak(panel)} day streak
                  </T>
                </View>
                <EventChart series={current} dates={panel.dates} width={Math.min(screenWidth, 760) - space.lg * 4 - 2} />
              </Surface>
            ) : null}

            <Tap
              onPress={() => router.push('/forecast')}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: space.md,
                padding: space.lg,
                borderRadius: radius.surface,
                backgroundColor: c.accentSoft,
                marginBottom: space.xl,
              }}>
              <View style={{ flex: 1 }}>
                <T variant="bodyStrong" style={{ color: c.accentOnSoft }}>
                  What comes next?
                </T>
                <T variant="caption" style={{ color: c.accentOnSoft, opacity: 0.85 }}>
                  See the forecast for the next 14 days
                </T>
              </View>
              <Icon as={ChevronRightIcon} size={20} color={c.accentOnSoft} />
            </Tap>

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

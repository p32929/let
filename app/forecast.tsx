import { Icon } from '@/components/ui/icon';
import { Stack } from 'expo-router';
import * as React from 'react';
import { View, ScrollView } from 'react-native';
import { useEventsStore } from '@/lib/stores/events-store';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getEventValuesForDateRange } from '@/db/operations/events';
import { format, parseISO, subDays } from 'date-fns';
import { forecast, MIN_DAYS, type EventForecast } from '@/lib/forecast';
import { HourglassIcon } from 'lucide-react-native';
import { T, Tap, useTheme, radius, space } from '@/lib/design/primitives';
import { tint } from '@/lib/design/tokens';
import { logError } from '@/lib/error-tracker';

// What to show as the main number for an event on a day.
function headline(f: EventForecast, i: number): string {
  const d = f.days[i];
  const chance = `${Math.round(d.probability * 100)}%`;
  if (f.event.type === 'boolean' || !d.expected) return chance;
  return d.probability >= 0.9 ? `~${d.expected}` : `${chance} · ~${d.expected}`;
}

export default function ForecastScreen() {
  const { events, loadEvents } = useEventsStore();
  const triedLoad = React.useRef(false);
  const insets = useSafeAreaInsets();
  const { c, isDark } = useTheme();
  const [forecasts, setForecasts] = React.useState<EventForecast[] | null>(null);
  const [selected, setSelected] = React.useState(0);
  // A tapped square in Past vs predicted: which event and which cell.
  const [cell, setCell] = React.useState<{ id: number; i: number } | null>(null);

  React.useEffect(() => {
    if (events.length === 0) {
      // Opened directly (e.g. a web reload): load events once, then show what there is.
      if (!triedLoad.current) {
        triedLoad.current = true;
        loadEvents().then(() => {
          if (useEventsStore.getState().events.length === 0) setForecasts([]);
        });
      } else {
        setForecasts([]);
      }
      return;
    }
    const today = format(new Date(), 'yyyy-MM-dd');
    const start = format(subDays(new Date(), 130), 'yyyy-MM-dd');
    Promise.all(
      events.map(async (event) => ({ event, values: await getEventValuesForDateRange(event.id, start, today) }))
    )
      .then((inputs) => setForecasts(forecast(inputs, today)))
      .catch((error) => {
        logError(error as Error, { action: 'build-forecast' });
        setForecasts([]);
      });
  }, [events]);

  const surface = {
    backgroundColor: c.surface,
    borderRadius: radius.surface,
    borderWidth: 1,
    borderColor: c.line,
  } as const;

  if (!forecasts) {
    return (
      <View style={{ flex: 1, backgroundColor: c.bg, padding: space.lg, gap: space.md }}>
        <Stack.Screen options={{ title: 'Forecast' }} />
        {[1, 2, 3].map((i) => (
          <View key={i} style={{ ...surface, height: 120 }} />
        ))}
      </View>
    );
  }

  const ready = forecasts.filter((f) => f.daysNeeded === 0);
  const waiting = forecasts.filter((f) => f.daysNeeded > 0);
  const days = ready[0]?.days.map((d) => d.date) ?? [];
  const sel = Math.min(selected, Math.max(0, days.length - 1));
  const dayRows = ready.map((f) => ({ f, d: f.days[sel] })).sort((a, b) => b.d.probability - a.d.probability);

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Stack.Screen options={{ title: 'Forecast' }} />
      <ScrollView
        contentContainerStyle={{
          padding: space.lg,
          paddingBottom: insets.bottom + 32,
          gap: space.lg,
          maxWidth: 760,
          width: '100%',
          alignSelf: 'center',
        }}>
        <View>
          <T variant="title">Next {days.length || 14} days</T>
          <T variant="body" tone="muted" style={{ marginTop: space.xs }}>
            A guess from the days you answered: the day of the week, your recent days, and things that repeat. Days you skipped are left out. Tap a day to see why.
          </T>
        </View>

        {ready.length === 0 ? (
          <View style={{ ...surface, padding: space.xl, alignItems: 'center' }}>
            <View
              style={{
                width: 52,
                height: 52,
                borderRadius: 16,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: c.accentSoft,
                marginBottom: space.md,
              }}>
              <Icon as={HourglassIcon} size={24} color={c.accent} />
            </View>
            <T variant="heading" style={{ textAlign: 'center' }}>
              Not enough history yet
            </T>
            <T variant="body" tone="muted" style={{ textAlign: 'center', marginTop: space.xs }}>
              {forecasts.length === 0
                ? 'Add an event and answer it for a while to see a forecast.'
                : `The forecast needs ${MIN_DAYS} answered days. Answer ${Math.min(...forecasts.map((f) => f.daysNeeded))} more to see it.`}
            </T>
          </View>
        ) : (
          <>
            {/* Day strip */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
              {days.map((date, i) => {
                const top = ready
                  .map((f) => ({ color: f.event.color, p: f.days[i].probability }))
                  .sort((a, b) => b.p - a.p)
                  .slice(0, 5);
                const likely = ready.filter((f) => f.days[i].probability >= 0.5).length;
                const active = i === sel;
                return (
                  <Tap
                    key={date}
                    onPress={() => setSelected(i)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={`${format(parseISO(date), 'EEEE, MMMM d')}, ${likely} likely`}
                    style={{
                      width: 66,
                      alignItems: 'center',
                      paddingVertical: space.sm,
                      borderRadius: radius.control,
                      backgroundColor: active ? c.accent : c.surface,
                      borderWidth: 1,
                      borderColor: active ? c.accent : c.line,
                    }}>
                    <T variant="micro" uppercase style={{ color: active ? c.accentText : c.textFaint }}>
                      {format(parseISO(date), 'EEE')}
                    </T>
                    <T variant="heading" style={{ color: active ? c.accentText : c.text }}>
                      {format(parseISO(date), 'd')}
                    </T>
                    <View style={{ gap: 3, marginVertical: 5 }}>
                      {top.map((t, k) => (
                        <View
                          key={k}
                          style={{
                            width: 40,
                            height: 5,
                            borderRadius: 3,
                            backgroundColor: active ? c.accentText : t.color,
                            opacity: 0.15 + t.p * 0.85,
                          }}
                        />
                      ))}
                    </View>
                    <T variant="micro" style={{ color: active ? c.accentText : c.textMuted }}>
                      {likely} likely
                    </T>
                  </Tap>
                );
              })}
            </ScrollView>

            {/* Selected day */}
            <View style={{ ...surface, padding: space.lg, gap: space.lg }}>
              <T variant="heading">{days[sel] ? format(parseISO(days[sel]), 'EEEE, MMMM d') : ''}</T>
              {dayRows.map(({ f, d }) => (
                <View key={f.event.id} style={{ gap: 6 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                    <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: f.event.color }} />
                    <T variant="bodyStrong" numberOfLines={1} style={{ flex: 1 }}>
                      {f.event.name}
                    </T>
                    <T variant="bodyStrong">{headline(f, sel)}</T>
                  </View>
                  <View style={{ height: 6, borderRadius: 3, backgroundColor: c.surfaceAlt, overflow: 'hidden' }}>
                    <View
                      style={{
                        width: `${Math.round(d.probability * 100)}%`,
                        height: 6,
                        borderRadius: 3,
                        backgroundColor: f.event.color,
                      }}
                    />
                  </View>
                  <T variant="caption" tone="muted">
                    {d.reason}
                  </T>
                </View>
              ))}
            </View>

            {/* Past vs predicted */}
            <View>
              <T variant="heading">Past vs predicted</T>
              <T variant="caption" tone="muted">Darker means more, or more likely. Tap a square to see that day.</T>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: space.xs }}>
                <T variant="caption" tone="muted">
                  ← Last 14 days
                </T>
                <T variant="caption" tone="muted">
                  Next 14 days →
                </T>
              </View>
            </View>
            <View style={{ ...surface, padding: space.lg, gap: space.md }}>
              {ready.map((f) => {
                const max = Math.max(1, ...f.past.map((p) => p.value ?? 0));
                const unit = f.event.unit ? ` ${f.event.unit}` : '';
                const picked = cell?.id === f.event.id ? cell.i : null;
                const readout = (() => {
                  if (picked === null) return null;
                  if (picked < f.past.length) {
                    const p = f.past[picked];
                    const v =
                      p.value === null
                        ? 'not answered'
                        : f.event.type === 'boolean'
                          ? p.value
                            ? 'Yes'
                            : 'No'
                          : `${p.value}${unit}`;
                    return `${format(parseISO(p.date), 'EEE d MMM')}: ${v}`;
                  }
                  const k = picked - f.past.length;
                  return `${format(parseISO(f.days[k].date), 'EEE d MMM')}: likely ${headline(f, k)}`;
                })();
                const square = (key: string, i: number, style: object) => (
                  <Tap
                    key={key}
                    onPress={() => setCell(picked === i ? null : { id: f.event.id, i })}
                    accessibilityLabel={`${f.event.name}, day ${i + 1}`}
                    style={{
                      flex: 1,
                      height: 18,
                      borderRadius: 4,
                      ...style,
                      ...(picked === i ? { borderWidth: 2, borderColor: c.text, borderStyle: 'solid' } : null),
                    }}>
                    {null}
                  </Tap>
                );
                return (
                  <View key={f.event.id}>
                    <T variant="caption" numberOfLines={1} style={{ marginBottom: 4 }}>
                      {f.event.name}
                    </T>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
                      {f.past.map((p, i) =>
                        square(p.date, i, {
                          // Not answered: an empty outline. A "no" or 0: a faint fill.
                          backgroundColor:
                            p.value === null ? 'transparent' : tint(f.event.color, 0.15 + 0.85 * (p.value / max), isDark),
                          borderWidth: p.value === null ? 1 : 0,
                          borderColor: c.lineStrong,
                          borderStyle: 'dashed',
                        })
                      )}
                      <View style={{ width: 2, height: 22, marginHorizontal: 3, backgroundColor: c.text }} />
                      {f.days.map((d, k) =>
                        square(d.date, f.past.length + k, {
                          borderWidth: 1,
                          borderColor: f.event.color,
                          backgroundColor: tint(f.event.color, d.probability, isDark),
                        })
                      )}
                    </View>
                    {readout ? (
                      <View
                        style={{
                          marginTop: 6,
                          alignSelf: 'flex-start',
                          paddingHorizontal: space.md,
                          paddingVertical: 4,
                          borderRadius: radius.pill,
                          backgroundColor: tint(f.event.color, isDark ? 0.3 : 0.16, isDark),
                        }}>
                        <T variant="caption" style={{ fontWeight: '600' }}>
                          {readout}
                        </T>
                      </View>
                    ) : null}
                  </View>
                );
              })}
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.lg, marginTop: space.xs }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <View
                    style={{ width: 14, height: 10, borderRadius: 2, borderWidth: 1, borderStyle: 'dashed', borderColor: c.lineStrong }}
                  />
                  <T variant="caption" tone="muted">
                    Not answered
                  </T>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <View style={{ width: 14, height: 10, borderRadius: 2, backgroundColor: tint(c.accent, 0.2, isDark) }} />
                  <T variant="caption" tone="muted">
                    No / low
                  </T>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <View style={{ width: 14, height: 10, borderRadius: 2, backgroundColor: c.accent }} />
                  <T variant="caption" tone="muted">
                    Yes / high
                  </T>
                </View>
              </View>
            </View>
          </>
        )}

        {waiting.length > 0 && (
          <View style={{ ...surface, padding: space.lg, gap: space.xs }}>
            <T variant="heading">Needs more answers</T>
            {waiting.map((f) => (
              <T key={f.event.id} variant="body" tone="muted">
                {f.event.name}: answer {f.daysNeeded} more {f.daysNeeded === 1 ? 'day' : 'days'} to see a forecast.
              </T>
            ))}
          </View>
        )}

        <T variant="caption" tone="faint" style={{ textAlign: 'center' }}>
          A forecast is a guess from patterns, not a promise.
        </T>
      </ScrollView>
    </View>
  );
}

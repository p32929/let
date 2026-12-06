import * as React from 'react';
import { View, Pressable } from 'react-native';
import Svg, { Line, Rect, Text as SvgText } from 'react-native-svg';
import { format, parseISO } from 'date-fns';
import { ArrowUpIcon, ArrowDownIcon, MinusIcon } from 'lucide-react-native';
import { Icon } from '@/components/ui/icon';
import { T, Tap, useTheme, radius, space } from '@/lib/design/primitives';
import { tint } from '@/lib/design/tokens';
import type { EventSeries } from '@/lib/prediction';

/**
 * One event, in its own units, one bar per day.
 *
 * A day is always selected (the latest by default) and its value is shown in a
 * bubble right above the chart, so a tap always shows something. Days that
 * were not answered are drawn as a dashed stub, never as a zero.
 */

const RANGES = [
  { days: 14, label: '2 weeks' },
  { days: 30, label: 'Month' },
  { days: 90, label: '3 months' },
] as const;

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const PAD = { left: 34, right: 6, top: 8, bottom: 22 };

const fmt = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));

export function EventChart({ series, dates, width }: { series: EventSeries; dates: string[]; width: number }) {
  const { c, isDark } = useTheme();
  const { event } = series;
  const [range, setRange] = React.useState<number>(30);
  const n = Math.min(range, dates.length);
  const start = dates.length - n;
  const [selected, setSelected] = React.useState<number | null>(null);
  // A new event or range starts on the latest day again.
  React.useEffect(() => setSelected(null), [event.id, range]);
  const sel = selected ?? n - 1;

  const days = React.useMemo(
    () =>
      Array.from({ length: n }, (_, k) => {
        const i = start + k;
        return {
          date: dates[i],
          answered: series.observed[i],
          value: series.observed[i] ? series.values[i] : null,
          text: series.observed[i] ? series.rawValues[i] : null,
        };
      }),
    [series, dates, start, n]
  );

  const isBool = event.type === 'boolean';
  const isText = event.type === 'string';
  const unit = event.unit ? ` ${event.unit}` : '';
  const answered = days.filter((d) => d.answered);
  const nums = answered.map((d) => d.value).filter((v): v is number => v !== null);
  const max = isBool ? 1 : Math.max(1, ...nums);
  const avg = nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;

  const describe = (d: (typeof days)[number]) => {
    if (!d.answered) return 'Not answered';
    if (isBool) return d.value ? 'Yes' : 'No';
    if (isText) return d.text ?? '';
    return `${fmt(d.value as number)}${unit}`;
  };

  // --- stats under the chart ------------------------------------------------
  const avgOf = (list: typeof days) => {
    const v = list.filter((d) => d.answered && d.value !== null).map((d) => d.value as number);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  };
  const allDays = React.useMemo(
    () =>
      dates.map((date, i) => ({
        date,
        answered: series.observed[i],
        value: series.observed[i] ? series.values[i] : null,
        text: null as string | null,
      })),
    [dates, series]
  );
  const last7 = avgOf(allDays.slice(-7));
  const prev7 = avgOf(allDays.slice(-14, -7));
  const bestDay = React.useMemo(() => {
    const by = Array.from({ length: 7 }, () => [] as number[]);
    allDays.forEach((d) => {
      if (d.answered && d.value !== null) by[parseISO(d.date).getDay()].push(d.value);
    });
    let best = -1;
    let bestVal = -Infinity;
    by.forEach((v, i) => {
      if (v.length < 2) return;
      const m = v.reduce((a, b) => a + b, 0) / v.length;
      if (m > bestVal) {
        bestVal = m;
        best = i;
      }
    });
    return best < 0 ? null : { day: WEEKDAYS[best], value: bestVal };
  }, [allDays]);
  const show = (v: number) => (isBool ? `${Math.round(v * 100)}%` : `${fmt(Math.round(v * 10) / 10)}${unit}`);

  const textCounts = React.useMemo(() => {
    if (!isText) return [];
    const m = new Map<string, number>();
    answered.forEach((d) => d.text && m.set(d.text, (m.get(d.text) ?? 0) + 1));
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  }, [answered, isText]);

  // --- geometry ---------------------------------------------------------------
  const height = 190;
  const plotW = width - PAD.left - PAD.right;
  const plotH = height - PAD.top - PAD.bottom;
  const slot = plotW / n;
  const barW = Math.max(2, Math.min(22, slot * 0.68));
  const xAt = (k: number) => PAD.left + k * slot + (slot - barW) / 2;
  const yAt = (v: number) => PAD.top + plotH - (v / max) * plotH;
  const gridValues = isBool ? [] : [0, max / 2, max];
  const labelEvery = n <= 14 ? 2 : n <= 30 ? 7 : 21;

  const selDay = days[sel];
  const tipLeft = Math.max(0, Math.min(width - 170, xAt(sel) + barW / 2 - 85));

  return (
    <View>
      {/* Range */}
      <View
        style={{
          flexDirection: 'row',
          backgroundColor: c.surfaceAlt,
          borderRadius: radius.pill,
          padding: 4,
          marginBottom: space.lg,
        }}>
        {RANGES.map((r) => {
          const active = range === r.days;
          return (
            <Tap
              key={r.days}
              onPress={() => setRange(r.days)}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              style={{
                flex: 1,
                height: 36,
                borderRadius: radius.pill,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: active ? c.accent : 'transparent',
              }}>
              <T variant="caption" style={{ fontWeight: '700', color: active ? c.accentText : c.textMuted }}>
                {r.label}
              </T>
            </Tap>
          );
        })}
      </View>

      {isText ? (
        <View style={{ gap: space.sm }}>
          <T variant="caption" tone="muted">
            Most common answers in this period
          </T>
          {textCounts.length === 0 ? (
            <T variant="body" tone="faint">
              No answers in this period.
            </T>
          ) : (
            textCounts.map(([label, count]) => (
              <View key={label} style={{ gap: 4 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <T variant="bodyStrong" numberOfLines={1} style={{ flex: 1 }}>
                    {label}
                  </T>
                  <T variant="body" tone="muted">
                    {count} {count === 1 ? 'day' : 'days'}
                  </T>
                </View>
                <View style={{ height: 10, borderRadius: 5, backgroundColor: c.surfaceAlt }}>
                  <View
                    style={{
                      width: `${(count / textCounts[0][1]) * 100}%`,
                      height: 10,
                      borderRadius: 5,
                      backgroundColor: event.color,
                    }}
                  />
                </View>
              </View>
            ))
          )}
        </View>
      ) : (
        <>
          {/* The selected day, always visible */}
          <View style={{ height: 58, marginBottom: 4 }}>
            <View
              style={{
                position: 'absolute',
                left: tipLeft,
                width: 170,
                paddingVertical: 8,
                paddingHorizontal: 12,
                borderRadius: 16,
                backgroundColor: selDay.answered ? tint(event.color, isDark ? 0.35 : 0.18, isDark) : c.surfaceAlt,
                alignItems: 'center',
              }}>
              <T variant="micro" tone="muted">
                {format(parseISO(selDay.date), 'EEE d MMM')}
                {sel === n - 1 ? ' · today' : ''}
              </T>
              <T variant="heading" tone={selDay.answered ? 'default' : 'faint'} numberOfLines={1}>
                {describe(selDay)}
              </T>
            </View>
          </View>

          <View style={{ width, height }}>
            <Svg width={width} height={height}>
              {gridValues.map((g) => (
                <React.Fragment key={g}>
                  <Line
                    x1={PAD.left}
                    x2={width - PAD.right}
                    y1={yAt(g)}
                    y2={yAt(g)}
                    stroke={c.lineStrong}
                    strokeWidth={1}
                    strokeDasharray={g === 0 ? undefined : '3,4'}
                  />
                  <SvgText x={PAD.left - 6} y={yAt(g) + 4} fill={c.textFaint} fontSize={10} textAnchor="end">
                    {fmt(Math.round(g * 10) / 10)}
                  </SvgText>
                </React.Fragment>
              ))}
              {isBool ? (
                <>
                  <SvgText x={PAD.left - 6} y={PAD.top + 10} fill={c.textFaint} fontSize={10} textAnchor="end">
                    Yes
                  </SvgText>
                  <SvgText x={PAD.left - 6} y={PAD.top + plotH} fill={c.textFaint} fontSize={10} textAnchor="end">
                    No
                  </SvgText>
                  <Line
                    x1={PAD.left}
                    x2={width - PAD.right}
                    y1={PAD.top + plotH}
                    y2={PAD.top + plotH}
                    stroke={c.lineStrong}
                    strokeWidth={1}
                  />
                </>
              ) : null}

              {sel !== null ? (
                <Rect x={PAD.left + sel * slot} y={PAD.top} width={slot} height={plotH} fill={c.text} opacity={0.07} rx={4} />
              ) : null}

              {days.map((d, k) => {
                const x = xAt(k);
                if (!d.answered || d.value === null) {
                  return (
                    <Rect
                      key={d.date}
                      x={x}
                      y={PAD.top + plotH - 6}
                      width={barW}
                      height={6}
                      rx={Math.min(3, barW / 2)}
                      fill="none"
                      stroke={c.lineStrong}
                      strokeWidth={1}
                      strokeDasharray="2,2"
                    />
                  );
                }
                // A "no" is a short grey bar: answered, but not the thing.
                const v = isBool ? (d.value ? 1 : 0.12) : Math.max(d.value, max * 0.015);
                const y = yAt(v);
                return (
                  <Rect
                    key={d.date}
                    x={x}
                    y={y}
                    width={barW}
                    height={PAD.top + plotH - y}
                    rx={Math.min(6, barW / 2)}
                    fill={isBool && !d.value ? c.lineStrong : event.color}
                    opacity={k === sel ? 1 : 0.85}
                  />
                );
              })}

              {avg !== null && !isBool ? (
                <>
                  <Line
                    x1={PAD.left}
                    x2={width - PAD.right}
                    y1={yAt(avg)}
                    y2={yAt(avg)}
                    stroke={c.text}
                    strokeWidth={1.5}
                    strokeDasharray="6,4"
                    opacity={0.6}
                  />
                </>
              ) : null}

              {days.map((d, k) =>
                (n - 1 - k) % labelEvery === 0 ? (
                  <SvgText
                    key={`l${d.date}`}
                    x={k === n - 1 ? width - PAD.right : PAD.left + k * slot + slot / 2}
                    y={height - 6}
                    fill={k === sel ? c.text : c.textFaint}
                    fontSize={10}
                    fontWeight={k === sel ? '700' : '400'}
                    textAnchor={k === n - 1 ? 'end' : 'middle'}>
                    {n <= 14 ? format(parseISO(d.date), 'EEEEE d') : format(parseISO(d.date), 'd MMM')}
                  </SvgText>
                ) : null
              )}
            </Svg>

            {/* One tap target per day, above the drawing. */}
            <View style={{ position: 'absolute', left: PAD.left, top: 0, height, flexDirection: 'row' }}>
              {days.map((d, k) => (
                <Pressable
                  key={d.date}
                  onPress={() => setSelected(k)}
                  accessibilityLabel={`${format(parseISO(d.date), 'EEEE d MMMM')}: ${describe(d)}`}
                  style={{ width: slot, height }}
                />
              ))}
            </View>
          </View>

          {/* Legend */}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.lg, marginTop: space.sm }}>
            {isBool ? (
              <>
                <Legend swatch={<View style={{ width: 12, height: 12, borderRadius: 4, backgroundColor: event.color }} />} label="Yes" />
                <Legend swatch={<View style={{ width: 12, height: 5, borderRadius: 2, backgroundColor: c.lineStrong }} />} label="No" />
              </>
            ) : (
              <Legend
                swatch={<View style={{ width: 16, height: 0, borderTopWidth: 2, borderStyle: 'dashed', borderColor: c.textMuted }} />}
                label={avg !== null ? `Average ${fmt(Math.round(avg * 10) / 10)}${unit}` : 'Average'}
              />
            )}
            <Legend
              swatch={<View style={{ width: 12, height: 6, borderRadius: 2, borderWidth: 1, borderStyle: 'dashed', borderColor: c.lineStrong }} />}
              label="Not answered"
            />
          </View>
          <T variant="caption" tone="faint" style={{ marginTop: space.sm }}>
            Tap any bar to see that day.
          </T>
        </>
      )}

      {/* Plain-language numbers */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.lg }}>
        <Stat
          label={isBool ? 'Yes on' : isText ? 'Answered' : 'Average'}
          value={
            isBool
              ? answered.length
                ? `${Math.round((nums.filter((v) => v > 0).length / answered.length) * 100)}%`
                : '–'
              : isText
                ? `${answered.length} days`
                : avg !== null
                  ? show(avg)
                  : '–'
          }
          sub={isBool ? `${nums.filter((v) => v > 0).length} of ${answered.length} answered days` : `${answered.length} of ${n} days answered`}
          bg={c.accentSoft}
          fg={c.accentOnSoft}
        />
        {!isText ? (
          <Stat
            label="Last 7 days"
            value={last7 !== null ? show(last7) : '–'}
            sub={
              last7 !== null && prev7 !== null
                ? last7 > prev7 * 1.03
                  ? `Up from ${show(prev7)}`
                  : last7 < prev7 * 0.97
                    ? `Down from ${show(prev7)}`
                    : 'About the same as before'
                : 'Not enough answers yet'
            }
            trend={last7 !== null && prev7 !== null ? (last7 > prev7 * 1.03 ? 1 : last7 < prev7 * 0.97 ? -1 : 0) : undefined}
            bg={c.tertiarySoft}
            fg={c.onTertiarySoft}
          />
        ) : null}
        {!isText && bestDay ? (
          <Stat
            label={isBool ? 'Most often on' : 'Highest on'}
            value={bestDay.day}
            sub={`Usually ${show(bestDay.value)}`}
            bg={c.secondarySoft}
            fg={c.onSecondarySoft}
          />
        ) : null}
      </View>
    </View>
  );
}

function Legend({ swatch, label }: { swatch: React.ReactNode; label: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      {swatch}
      <T variant="caption" tone="muted">
        {label}
      </T>
    </View>
  );
}

function Stat({
  label,
  value,
  sub,
  bg,
  fg,
  trend,
}: {
  label: string;
  value: string;
  sub: string;
  bg: string;
  fg: string;
  trend?: number;
}) {
  return (
    <View style={{ flexGrow: 1, flexBasis: 140, padding: space.md, borderRadius: 20, backgroundColor: bg }}>
      <T variant="caption" style={{ color: fg, opacity: 0.8 }}>
        {label}
      </T>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        {trend !== undefined ? (
          <Icon as={trend > 0 ? ArrowUpIcon : trend < 0 ? ArrowDownIcon : MinusIcon} size={18} color={fg} />
        ) : null}
        <T variant="title" style={{ color: fg }} numberOfLines={1}>
          {value}
        </T>
      </View>
      <T variant="caption" style={{ color: fg, opacity: 0.8 }}>
        {sub}
      </T>
    </View>
  );
}

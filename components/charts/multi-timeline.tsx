import * as React from 'react';
import { View, type GestureResponderEvent } from 'react-native';
import Svg, { Line, Path, Circle, Rect, Text as SvgText, G } from 'react-native-svg';
import { format, parseISO, getDay, isSameMonth } from 'date-fns';
import { T, Tap, useTheme, radius, space } from '@/lib/design/primitives';
import type { Event } from '@/types/events';

/**
 * Every tracked habit on one timeline, past and projected.
 *
 * The scales are hopelessly different (hours of sleep, cups of coffee, a yes/no
 * flag), so each line is drawn against its own range. That makes the chart a
 * picture of *shape* rather than of magnitude: it answers "what moves with
 * what, and where is it heading". Actual numbers are never inferred from the
 * y-position, they are read out in their real units for whichever day is
 * selected, which is the only honest way to combine series like these.
 */

export interface SeriesInput {
  event: Event;
  /** Observed value per axis index, null where unrecorded or in the future. */
  actual: (number | null)[];
  /** Predicted value per axis index, null outside the forecast. */
  forecast: (number | null)[];
  lower: (number | null)[];
  upper: (number | null)[];
  isProbability: boolean;
  /** Raw text per axis index, for events that are not numeric. */
  text?: (string | null)[];
}

export interface MultiTimelineProps {
  dates: string[];
  /** Index of the first forecast day. */
  firstFutureIndex: number;
  series: SeriesInput[];
  hidden: Set<number>;
  onToggle: (eventId: number) => void;
  selected: number | null;
  onSelect: (index: number | null) => void;
  width: number;
  height?: number;
}

const PAD = { left: 8, right: 8, top: 12, bottom: 30 };

export function MultiTimeline({
  dates,
  firstFutureIndex,
  series,
  hidden,
  onToggle,
  selected,
  onSelect,
  width,
  height = 230,
}: MultiTimelineProps) {
  const { c } = useTheme();

  const plotW = Math.max(30, width - PAD.left - PAD.right);
  const plotH = height - PAD.top - PAD.bottom;
  const step = dates.length > 1 ? plotW / (dates.length - 1) : plotW;
  const xAt = (i: number) => PAD.left + i * step;

  const visible = series.filter((s) => !hidden.has(s.event.id) && s.actual.some((v) => v !== null));

  /**
   * Centred rolling mean used for drawing only.
   *
   * Eight raw daily series on one axis is a scribble. Smoothing turns each into
   * a readable trend, and the exact day is still available by touching the
   * chart, so nothing is lost. Gaps are skipped rather than treated as zero.
   */
  const smooth = React.useCallback((values: (number | null)[], window = 7) => {
    const half = Math.floor(window / 2);
    return values.map((v, i) => {
      if (v === null) return null;
      let sum = 0;
      let count = 0;
      for (let j = Math.max(0, i - half); j <= Math.min(values.length - 1, i + half); j++) {
        const x = values[j];
        if (x !== null) {
          sum += x;
          count++;
        }
      }
      return count > 0 ? sum / count : null;
    });
  }, []);

  /** Each line is scaled to its own observed range, so shapes are comparable. */
  const scaled = React.useMemo(
    () =>
      visible.map((s) => {
        // Smooth across the join so the line does not kink at today.
        const joined = s.actual.map((v, i) => (i < firstFutureIndex ? v : s.forecast[i]));
        const sm = smooth(joined);
        const all: number[] = [];
        for (const v of sm) if (v !== null) all.push(v);
        const lo = s.isProbability ? 0 : Math.min(...all);
        const hi = s.isProbability ? 1 : Math.max(...all);
        const range = hi - lo || 1;
        const y = (v: number) => PAD.top + plotH - ((v - lo) / range) * plotH * 0.88 - plotH * 0.06;
        return { s, y, sm };
      }),
    [visible, plotH, firstFutureIndex, smooth]
  );

  const linePath = (pts: { x: number; y: number }[]) =>
    pts.length === 0
      ? ''
      : pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

  const divider = xAt(Math.max(0, firstFutureIndex - 1));

  const dows = React.useMemo(() => dates.map((d) => getDay(parseISO(d))), [dates]);

  /** Contiguous runs of Saturday/Sunday, as pixel bands. */
  const weekendBands = React.useMemo(() => {
    const bands: { x: number; width: number }[] = [];
    let start: number | null = null;
    for (let i = 0; i <= dows.length; i++) {
      const isWeekend = i < dows.length && (dows[i] === 0 || dows[i] === 6);
      if (isWeekend && start === null) start = i;
      if (!isWeekend && start !== null) {
        const x = xAt(start) - step / 2;
        bands.push({ x: Math.max(PAD.left, x), width: (i - start) * step });
        start = null;
      }
    }
    return bands;
  }, [dows, step]);

  /**
   * Roughly one label per 90px, snapped to indices that actually exist, with
   * the first and last pulled inside the plot so they are not clipped.
   */
  const ticks = React.useMemo(() => {
    if (dates.length === 0) return [];
    const count = Math.max(2, Math.min(7, Math.floor(plotW / 90)));
    const stride = Math.max(1, Math.round((dates.length - 1) / (count - 1)));
    const idx: number[] = [];
    for (let i = 0; i < dates.length; i += stride) idx.push(i);
    if (idx[idx.length - 1] !== dates.length - 1) idx.push(dates.length - 1);

    // Does the span cross a month boundary? If not, the month is noise.
    const multiMonth = !isSameMonth(parseISO(dates[0]), parseISO(dates[dates.length - 1]));

    return idx.map((i) => ({
      index: i,
      x: xAt(i),
      day: format(parseISO(dates[i]), 'EEE'),
      date: multiMonth ? format(parseISO(dates[i]), 'd MMM') : format(parseISO(dates[i]), 'd'),
      anchor: (i === 0 ? 'start' : i === dates.length - 1 ? 'end' : 'middle') as
        | 'start'
        | 'middle'
        | 'end',
    }));
  }, [dates, plotW, step]);

  const pick = (evt: GestureResponderEvent) => {
    const i = Math.round((evt.nativeEvent.locationX - PAD.left) / step);
    onSelect(Math.max(0, Math.min(dates.length - 1, i)));
  };

  return (
    <View>
      <View style={{ width, height }}>
        <Svg width={width} height={height}>
          {/* Weekend bands. Habit data is overwhelmingly a weekly story, and a
              shaded Saturday and Sunday makes that rhythm visible without
              anyone having to read a single label. */}
          {weekendBands.map((b, i) => (
            <Rect
              key={`wk${i}`}
              x={b.x}
              y={PAD.top}
              width={b.width}
              height={plotH}
              fill={c.text}
              opacity={0.045}
            />
          ))}

          {/* Everything right of the divider is projection, not record. */}
          <Rect
            x={divider}
            y={PAD.top}
            width={Math.max(0, width - PAD.right - divider)}
            height={plotH}
            fill={c.textFaint}
            opacity={0.06}
          />

          {scaled.map(({ s, y, sm }) => {
            const past: { x: number; y: number }[] = [];
            for (let i = 0; i < firstFutureIndex; i++) {
              const v = sm[i];
              if (v !== null) past.push({ x: xAt(i), y: y(v) });
            }
            const future: { x: number; y: number }[] = [];
            // Start the projection at the last real point so it reads as one line.
            if (past.length) future.push(past[past.length - 1]);
            for (let i = firstFutureIndex; i < dates.length; i++) {
              const v = sm[i];
              if (v !== null) future.push({ x: xAt(i), y: y(v) });
            }
            return (
              <G key={s.event.id}>
                <Path d={linePath(past)} stroke={s.event.color} strokeWidth={1.6} fill="none" />
                {future.length > 1 ? (
                  <Path
                    d={linePath(future)}
                    stroke={s.event.color}
                    strokeWidth={1.8}
                    strokeDasharray="4,3"
                    fill="none"
                    opacity={0.9}
                  />
                ) : null}
              </G>
            );
          })}

          <Line
            x1={divider}
            y1={PAD.top}
            x2={divider}
            y2={PAD.top + plotH}
            stroke={c.lineStrong}
            strokeWidth={1}
          />

          {selected !== null ? (
            <G>
              <Line
                x1={xAt(selected)}
                y1={PAD.top}
                x2={xAt(selected)}
                y2={PAD.top + plotH}
                stroke={c.text}
                strokeWidth={1}
              />
              {scaled.map(({ s, y, sm }) => {
                const v = sm[selected];
                if (v === null) return null;
                return (
                  <Circle
                    key={s.event.id}
                    cx={xAt(selected)}
                    cy={y(v)}
                    r={3.5}
                    fill={s.event.color}
                    stroke={c.surface}
                    strokeWidth={1.5}
                  />
                );
              })}
            </G>
          ) : null}

          {/* Dated ticks along the axis, with the weekday named. A chart whose
              only labels are "first day", "today" and "last day" makes the
              reader count pixels to place anything in between. */}
          {ticks.map((t) => (
            <G key={`tick${t.index}`}>
              <Line
                x1={t.x}
                y1={PAD.top + plotH}
                x2={t.x}
                y2={PAD.top + plotH + 4}
                stroke={c.lineStrong}
                strokeWidth={1}
              />
              <SvgText
                x={t.x}
                y={height - 14}
                fill={c.textFaint}
                fontSize={9}
                textAnchor={t.anchor}>
                {t.day}
              </SvgText>
              <SvgText
                x={t.x}
                y={height - 4}
                fill={c.textFaint}
                fontSize={8.5}
                textAnchor={t.anchor}>
                {t.date}
              </SvgText>
            </G>
          ))}

          {/* Today gets a named marker so the divider is never ambiguous. */}
          <SvgText
            x={divider}
            y={PAD.top - 2}
            fill={c.text}
            fontSize={9}
            fontWeight="600"
            textAnchor="middle">
            today
          </SvgText>
        </Svg>

        {/* Touch target sits above the SVG: a plain view takes part in the
            responder system on every platform, an <svg> does not. */}
        <View
          style={{ position: 'absolute', left: 0, top: 0, width, height }}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel="Timeline. Scrub to read any day, past or projected."
          accessibilityValue={{ text: selected !== null ? dates[selected] : 'nothing selected' }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(e) => {
            const d = e.nativeEvent.actionName === 'increment' ? 1 : -1;
            onSelect(Math.max(0, Math.min(dates.length - 1, (selected ?? firstFutureIndex) + d)));
          }}
          onStartShouldSetResponder={() => true}
          onMoveShouldSetResponder={() => true}
          onResponderTerminationRequest={() => false}
          onResponderGrant={pick}
          onResponderMove={pick}
          onResponderRelease={() => {}}
        />
      </View>

      {/* Legend doubles as the on/off control, so a busy chart can be thinned
          without hiding the data behind a separate settings surface. */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.md }}>
        {series.map((s) => {
          const off = hidden.has(s.event.id);
          return (
            <Tap
              key={s.event.id}
              onPress={() => onToggle(s.event.id)}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                paddingVertical: 5,
                paddingHorizontal: space.sm + 2,
                borderRadius: radius.pill,
                borderWidth: 1,
                borderColor: off ? c.line : s.event.color,
                backgroundColor: off ? 'transparent' : c.surfaceAlt,
                opacity: off ? 0.45 : 1,
              }}>
              <View
                style={{
                  width: 10,
                  height: 3,
                  borderRadius: 2,
                  backgroundColor: off ? c.textFaint : s.event.color,
                }}
              />
              <T variant="micro" tone={off ? 'faint' : 'default'}>
                {s.event.name}
              </T>
            </Tap>
          );
        })}
      </View>

      <T variant="caption" tone="muted" style={{ marginTop: space.md }}>
        Tap a name to show or hide its line. Lines are 7-day averages scaled to each event's own
        range, so they compare shape, not amount. Dashed is projected. Touch the chart to read any
        single day.
      </T>
    </View>
  );
}

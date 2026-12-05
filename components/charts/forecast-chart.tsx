import * as React from 'react';
import { View } from 'react-native';
import Svg, { Line, Path, Circle, Rect, Text as SvgText, G } from 'react-native-svg';
import { Text } from '@/components/ui/text';
import { format, parseISO } from 'date-fns';
import type { BacktestPoint, PredictionPoint } from '@/lib/prediction/engine';

/**
 * Observed history, out-of-sample predictions, and the forward projection with
 * its uncertainty band, on one time axis.
 *
 * The predicted line drawn over history is deliberately the *backtest* line:
 * each of those points was produced by a model that had not seen that day.
 * Plotting an in-sample fit here would look far more impressive and would
 * tell the user nothing about whether the forecast can be trusted.
 */

export interface ForecastChartProps {
  backtest: BacktestPoint[];
  forecast: PredictionPoint[];
  /** Probability targets are drawn on a fixed 0-100% axis. */
  isProbability: boolean;
  unit?: string | null;
  color: string;
  isDark: boolean;
  width: number;
  height?: number;
  /** Cap on how many recent historical days to draw. */
  maxHistory?: number;
}

const PAD = { left: 42, right: 12, top: 14, bottom: 26 };

export function ForecastChart({
  backtest,
  forecast,
  isProbability,
  unit,
  color,
  isDark,
  width,
  height = 230,
  maxHistory = 60,
}: ForecastChartProps) {
  const axis = isDark ? '#3f3f46' : '#d4d4d8';
  const gridColor = isDark ? '#27272a' : '#f0f0f1';
  const labelColor = isDark ? '#a1a1aa' : '#71717a';
  const actualColor = isDark ? '#fafafa' : '#18181b';

  const history = backtest.slice(-maxHistory);

  if (history.length < 2 && forecast.length === 0) {
    return (
      <View className="items-center justify-center py-10">
        <Text className="text-sm text-muted-foreground">Not enough data to chart.</Text>
      </View>
    );
  }

  const total = history.length + forecast.length;
  const plotW = Math.max(40, width - PAD.left - PAD.right);
  const plotH = height - PAD.top - PAD.bottom;
  const step = total > 1 ? plotW / (total - 1) : plotW;

  // Vertical scale spans actuals, predictions and band edges so nothing clips.
  const allValues: number[] = [];
  for (const b of history) allValues.push(b.actual, b.predicted);
  for (const f of forecast) allValues.push(f.value, f.lower, f.upper);

  let yMin: number;
  let yMax: number;
  if (isProbability) {
    yMin = 0;
    yMax = 1;
  } else {
    const lo = Math.min(...allValues);
    const hi = Math.max(...allValues);
    const span = hi - lo || Math.max(1, Math.abs(hi) * 0.2);
    yMin = lo - span * 0.12;
    yMax = hi + span * 0.12;
  }
  const yRange = yMax - yMin || 1;

  const xAt = (i: number) => PAD.left + i * step;
  const yAt = (v: number) => PAD.top + plotH - ((v - yMin) / yRange) * plotH;

  const linePath = (pts: { x: number; y: number }[]) =>
    pts.length === 0
      ? ''
      : pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ');

  const actualPts = history.map((b, i) => ({ x: xAt(i), y: yAt(b.actual) }));
  const predPts = history.map((b, i) => ({ x: xAt(i), y: yAt(b.predicted) }));

  // The forecast line starts at the last actual point so it reads as continuous.
  const forecastStart = actualPts.length
    ? [actualPts[actualPts.length - 1]]
    : [];
  const forecastPts = [
    ...forecastStart,
    ...forecast.map((f, i) => ({ x: xAt(history.length + i), y: yAt(f.value) })),
  ];

  // Uncertainty band as a closed polygon: upper edge forward, lower edge back.
  const bandPath = (() => {
    if (forecast.length === 0) return '';
    const upper = forecast.map((f, i) => ({ x: xAt(history.length + i), y: yAt(f.upper) }));
    const lower = forecast.map((f, i) => ({ x: xAt(history.length + i), y: yAt(f.lower) }));
    const anchor = actualPts.length ? actualPts[actualPts.length - 1] : upper[0];
    const up = [anchor, ...upper].map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ');
    const down = [...lower].reverse().map((p) => `L${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ');
    return `${up} ${down} L${anchor.x.toFixed(2)},${anchor.y.toFixed(2)} Z`;
  })();

  const divider = history.length > 0 ? xAt(history.length - 1) : PAD.left;

  // Four gridlines, labelled in the target's own units.
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => yMin + f * yRange);
  const fmtTick = (v: number) =>
    isProbability ? `${Math.round(v * 100)}%` : Math.abs(v) >= 10 ? v.toFixed(0) : v.toFixed(1);

  // Date labels: first, the divider, and the last forecast day.
  const dateLabels: { x: number; label: string }[] = [];
  if (history.length) {
    dateLabels.push({ x: xAt(0), label: format(parseISO(history[0].date), 'MMM d') });
    dateLabels.push({ x: divider, label: 'today' });
  }
  if (forecast.length) {
    dateLabels.push({
      x: xAt(total - 1),
      label: format(parseISO(forecast[forecast.length - 1].date), 'MMM d'),
    });
  }

  return (
    <View>
      <Svg width={width} height={height}>
        {ticks.map((t, i) => (
          <G key={`grid-${i}`}>
            <Line
              x1={PAD.left}
              y1={yAt(t)}
              x2={width - PAD.right}
              y2={yAt(t)}
              stroke={gridColor}
              strokeWidth={1}
            />
            <SvgText
              x={PAD.left - 6}
              y={yAt(t) + 3.5}
              fill={labelColor}
              fontSize={9}
              textAnchor="end"
            >
              {fmtTick(t)}
            </SvgText>
          </G>
        ))}

        {/* Forecast region tint, so projection is visually distinct from history */}
        {forecast.length > 0 && (
          <Rect
            x={divider}
            y={PAD.top}
            width={Math.max(0, width - PAD.right - divider)}
            height={plotH}
            fill={color}
            opacity={0.05}
          />
        )}

        {bandPath !== '' && <Path d={bandPath} fill={color} opacity={0.18} />}

        {/* Out-of-sample predictions over history */}
        <Path
          d={linePath(predPts)}
          stroke={color}
          strokeWidth={1.5}
          strokeDasharray="3,3"
          fill="none"
          opacity={0.85}
        />

        {/* What actually happened */}
        <Path d={linePath(actualPts)} stroke={actualColor} strokeWidth={1.8} fill="none" />

        {/* Projection */}
        <Path d={linePath(forecastPts)} stroke={color} strokeWidth={2.2} fill="none" />

        {forecast.map((f, i) => (
          <Circle
            key={`fc-${f.date}`}
            cx={xAt(history.length + i)}
            cy={yAt(f.value)}
            r={2.8}
            fill={color}
          />
        ))}

        {/* today divider */}
        {history.length > 0 && (
          <Line
            x1={divider}
            y1={PAD.top}
            x2={divider}
            y2={PAD.top + plotH}
            stroke={axis}
            strokeWidth={1}
            strokeDasharray="2,3"
          />
        )}

        <Line
          x1={PAD.left}
          y1={PAD.top + plotH}
          x2={width - PAD.right}
          y2={PAD.top + plotH}
          stroke={axis}
          strokeWidth={1}
        />

        {dateLabels.map((d, i) => (
          <SvgText
            key={`dl-${i}`}
            x={Math.min(Math.max(d.x, PAD.left + 10), width - PAD.right - 10)}
            y={height - 8}
            fill={labelColor}
            fontSize={9}
            textAnchor="middle"
          >
            {d.label}
          </SvgText>
        ))}
      </Svg>

      <View className="mt-2 flex-row flex-wrap items-center gap-x-4 gap-y-1 px-1">
        <Legend swatch={<View style={{ width: 14, height: 2, backgroundColor: actualColor }} />} label="What happened" />
        <Legend
          swatch={
            <View className="flex-row items-center" style={{ width: 14 }}>
              <View style={{ width: 4, height: 2, backgroundColor: color }} />
              <View style={{ width: 3 }} />
              <View style={{ width: 4, height: 2, backgroundColor: color }} />
            </View>
          }
          label="Predicted (days the model never saw)"
        />
        {forecast.length > 0 && (
          <Legend
            swatch={<View style={{ width: 14, height: 8, backgroundColor: color, opacity: 0.25 }} />}
            label="Projection, 80% range"
          />
        )}
      </View>
      {unit && !isProbability ? (
        <Text className="mt-1 px-1 text-[10px] text-muted-foreground">Values in {unit}</Text>
      ) : null}
    </View>
  );
}

function Legend({ swatch, label }: { swatch: React.ReactNode; label: string }) {
  return (
    <View className="flex-row items-center gap-1.5">
      {swatch}
      <Text className="text-[10px] text-muted-foreground">{label}</Text>
    </View>
  );
}

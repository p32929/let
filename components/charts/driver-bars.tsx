import * as React from 'react';
import { View } from 'react-native';
import { T, useTheme, space } from '@/lib/design/primitives';
import type { Driver } from '@/lib/prediction/engine';

/**
 * Attribution for a single prediction.
 *
 * Bars run left and right from a centre line so direction is readable without
 * reading the labels. Length is each driver's share of the total movement away
 * from the long-run average. Because the model is linear these contributions
 * sum exactly to the prediction: this is a decomposition, not an approximation
 * of one.
 */
export function DriverBars({
  drivers,
  isDark,
  limit = 6,
}: {
  drivers: Driver[];
  isDark: boolean;
  limit?: number;
}) {
  const { c } = useTheme();
  const shown = drivers.slice(0, limit);

  if (shown.length === 0) {
    return (
      <T variant="caption" tone="muted">
        Nothing is pushing this away from your long-run average.
      </T>
    );
  }

  const maxShare = Math.max(...shown.map((d) => d.share), 1e-6);

  return (
    <View style={{ gap: space.lg }}>
      {shown.map((d) => {
        const positive = d.contribution >= 0;
        const widthPct = Math.max(5, (d.share / maxShare) * 100);
        const barColor = positive ? c.positive : c.negative;

        return (
          <View key={d.featureKey} style={{ gap: 6 }}>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.sm }}>
              <T variant="body" style={{ flex: 1 }} numberOfLines={2}>
                {capitalise(d.label)}
              </T>
              <T variant="caption" mono tone="faint">
                {(d.share * 100).toFixed(0)}%
              </T>
            </View>

            <View style={{ height: 8, flexDirection: 'row', alignItems: 'center' }}>
              <View style={{ flex: 1, alignItems: 'flex-end' }}>
                {!positive ? (
                  <View
                    style={{
                      width: `${widthPct / 2}%`,
                      height: 7,
                      backgroundColor: barColor,
                      borderTopLeftRadius: 4,
                      borderBottomLeftRadius: 4,
                    }}
                  />
                ) : null}
              </View>
              <View style={{ width: 1, height: 11, backgroundColor: c.lineStrong }} />
              <View style={{ flex: 1 }}>
                {positive ? (
                  <View
                    style={{
                      width: `${widthPct / 2}%`,
                      height: 7,
                      backgroundColor: barColor,
                      borderTopRightRadius: 4,
                      borderBottomRightRadius: 4,
                    }}
                  />
                ) : null}
              </View>
            </View>

            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'baseline',
              }}>
              {/* A phrased label ("it isn't a Saturday") already contains the
                  value, so repeating it as "currently no" contradicts itself. */}
              <T variant="caption" tone="faint">
                {d.valueInLabel ? '' : `currently ${d.displayValue}`}
              </T>
              <T variant="caption" style={{ color: barColor, fontWeight: '600' }}>
                {positive ? 'pushes up' : 'pushes down'}
              </T>
            </View>
          </View>
        );
      })}
    </View>
  );
}

function capitalise(s: string): string {
  return s.length === 0 ? s : s[0].toUpperCase() + s.slice(1);
}

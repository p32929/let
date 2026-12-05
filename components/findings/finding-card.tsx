import * as React from 'react';
import { View } from 'react-native';
import { T, Surface, Tap, useTheme, radius, space } from '@/lib/design/primitives';
import { tint } from '@/lib/design/tokens';
import type { Finding, EvidenceTier } from '@/lib/prediction/patterns';

/**
 * One finding, with its evidence attached rather than hidden behind a tap.
 *
 * The claim is the headline, the effect size is the number that matters, and
 * the groups it rests on sit directly underneath. The statistics line is last
 * and quiet: it is there so the claim can be checked, not to decorate.
 */

const TIER_TONE: Record<EvidenceTier, 'positive' | 'caution' | 'faint'> = {
  confirmed: 'positive',
  emerging: 'caution',
  early: 'faint',
};

const TIER_TEXT: Record<EvidenceTier, string> = {
  confirmed: 'Confirmed',
  emerging: 'Emerging',
  early: 'Early signal',
};

export function FindingCard({ finding }: { finding: Finding }) {
  const { c, isDark } = useTheme();
  const [open, setOpen] = React.useState(false);

  const tierColor =
    finding.tier === 'confirmed'
      ? c.positive
      : finding.tier === 'emerging'
        ? c.caution
        : c.textFaint;

  return (
    <Surface padded={false} style={{ marginBottom: space.md }}>
      <View style={{ padding: space.lg }}>
        {/* Which events this is about. Data colour, never the UI accent. */}
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.sm,
            marginBottom: space.md,
          }}>
          <View style={{ flexDirection: 'row', gap: 3 }}>
            {finding.events.map((e) => (
              <View
                key={e.id}
                style={{ width: 16, height: 3, borderRadius: 2, backgroundColor: e.color }}
              />
            ))}
          </View>
          <T variant="micro" tone="faint" uppercase numberOfLines={1} style={{ flex: 1 }}>
            {finding.events.map((e) => e.name).join('  +  ')}
          </T>
        </View>

        <T variant="heading" style={{ lineHeight: 24 }}>
          {finding.statement}
        </T>

        {/* The number that says whether it matters */}
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'baseline',
            gap: space.sm,
            marginTop: space.md,
            flexWrap: 'wrap',
          }}>
          <T
            variant="title"
            mono
            // Neutral on purpose: more or less is not good or bad by itself
            // (fewer coffees is not "bad"), so the number is not judged.
            style={{ fontSize: 22, color: c.accent }}>
            {finding.effectDisplay}
          </T>
          {finding.ciDisplay ? (
            <T variant="caption" tone="faint" mono>
              likely between {finding.ciDisplay.replace(' to ', ' and ')}
            </T>
          ) : null}
        </View>

        {/* Evidence */}
        <View
          style={{
            marginTop: space.lg,
            backgroundColor: c.surfaceAlt,
            borderRadius: radius.control,
            paddingVertical: space.sm,
            paddingHorizontal: space.md,
          }}>
          {finding.evidence.map((row, i) => (
            <View
              key={i}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                paddingVertical: 5,
              }}>
              <T
                variant="caption"
                tone="muted"
                style={{ flex: 1, paddingRight: space.sm }}
                numberOfLines={1}>
                {row.label}
              </T>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.sm }}>
                <T variant="caption" mono>
                  {row.value}
                </T>
                {row.n !== undefined ? (
                  <T variant="micro" tone="faint" mono style={{ minWidth: 52, textAlign: 'right' }}>
                    {row.n} {row.n === 1 ? 'day' : 'days'}
                  </T>
                ) : null}
              </View>
            </View>
          ))}
        </View>
      </View>

      {/* What else was true about those days. This is the follow-up question a
          person asks the moment they read the headline, so it is answered
          inline rather than hidden behind the statistics. */}
      {finding.context.length > 0 ? (
        <View
          style={{
            paddingHorizontal: space.lg,
            paddingBottom: space.lg,
            marginTop: -space.sm,
          }}>
          <T variant="micro" tone="faint" uppercase style={{ marginBottom: space.sm }}>
            On those days you also
          </T>
          <View style={{ gap: 6 }}>
            {finding.context.map((ctx) => (
              <View
                key={ctx.eventId}
                style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                <View
                  style={{ width: 10, height: 3, borderRadius: 2, backgroundColor: ctx.color }}
                />
                <T variant="caption" tone="muted" style={{ flex: 1 }}>
                  {ctx.text}
                </T>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      {/* Evidence grade, expandable into the method behind it */}
      <Tap
        onPress={() => setOpen((v) => !v)}
        style={{
          borderTopWidth: 1,
          borderTopColor: c.line,
          paddingHorizontal: space.lg,
          paddingVertical: space.md,
          backgroundColor:
            finding.tier === 'confirmed' ? tint(c.positive, 0.08, isDark) : 'transparent',
        }}>
        <View
          style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: tierColor }} />
            <T variant="caption" tone={TIER_TONE[finding.tier]} style={{ fontWeight: '600' }}>
              {TIER_TEXT[finding.tier]}
            </T>
          </View>
          <T variant="caption" tone="faint" mono>
            {finding.n} days · {open ? 'hide' : 'how'}
          </T>
        </View>

        {open ? (
          <View style={{ marginTop: space.md, gap: space.xs }}>
            <T variant="caption" tone="muted">
              {finding.testName}
            </T>
            <T variant="caption" tone="faint" mono>
              p = {finding.p.toExponential(1)} · q = {finding.q.toExponential(1)} after correction
            </T>
            <T variant="caption" tone="faint">
              Compared {finding.comparison}. Smallest group: {finding.minGroupSize} days.
            </T>
          </View>
        ) : null}
      </Tap>
    </Surface>
  );
}

import * as React from 'react';
import { View, TextInput } from 'react-native';
import { MinusIcon, PlusIcon, SlidersHorizontalIcon } from 'lucide-react-native';
import { router } from 'expo-router';
import { Icon } from '@/components/ui/icon';
import { Switch } from '@/components/ui/switch';
import { T, Tap, useTheme, radius, space, fontFamily } from '@/lib/design/primitives';
import { tint } from '@/lib/design/tokens';
import type { Event } from '@/types/events';
import { getEventValue, setEventValue } from '@/db/operations/events';
import { formatDate } from '@/lib/date-utils';

interface EventTrackerProps {
  event: Event;
  date: Date;
}

/**
 * One tracked event for one day.
 *
 * The row carries the event's own colour as a spine so a long list stays
 * scannable, and fills faintly once logged so "done today" is visible at a
 * glance without a badge or a tick. Numbers are mono so a column of them lines
 * up. The settings affordance is deliberately quiet: it is used rarely and
 * should not compete with the control that is used daily.
 */
export function EventTracker({ event, date }: EventTrackerProps) {
  const { c, isDark } = useTheme();
  const [value, setValue] = React.useState<string>('');
  const [loading, setLoading] = React.useState(true);
  const dateStr = formatDate(date);

  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const existing = await getEventValue(event.id, dateStr);
        if (cancelled) return;
        setValue(existing ? existing.value : event.type === 'boolean' ? 'false' : '');
      } catch (err) {
        console.error('Failed to load event value:', err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [event.id, dateStr]);

  const save = React.useCallback(
    async (next: string) => {
      try {
        await setEventValue(event.id, dateStr, next);
      } catch (err) {
        console.error('Failed to save event value:', err);
      }
    },
    [event.id, dateStr]
  );

  const commit = (next: string) => {
    setValue(next);
    void save(next);
  };

  const num = value === '' ? 0 : Number(value);
  const filled =
    event.type === 'boolean'
      ? value === 'true'
      : event.type === 'number'
        ? value !== '' && num > 0
        : value.trim() !== '';

  if (loading) {
    return (
      <View
        style={{
          height: 68,
          borderRadius: radius.surface,
          backgroundColor: c.surface,
          borderWidth: 1,
          borderColor: c.line,
          borderLeftWidth: 3,
          borderLeftColor: c.line,
        }}
      />
    );
  }

  const Body = (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: filled ? tint(event.color, 0.055, isDark) : c.surface,
        borderRadius: radius.surface,
        borderWidth: 1,
        borderColor: filled ? tint(event.color, 0.22, isDark) : c.line,
        borderLeftWidth: 3,
        borderLeftColor: event.color,
        paddingLeft: space.lg,
        paddingRight: space.sm,
        paddingVertical: space.md,
        minHeight: 68,
      }}>
      <View style={{ flex: 1, paddingRight: space.md }}>
        <T variant="bodyStrong" numberOfLines={1}>
          {event.name}
        </T>
        {event.unit ? (
          <T variant="micro" tone="faint" uppercase style={{ marginTop: 2 }}>
            {event.unit}
          </T>
        ) : null}
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        {event.type === 'boolean' ? (
          <Switch checked={value === 'true'} onCheckedChange={(on) => commit(String(on))} />
        ) : null}

        {event.type === 'number' ? (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              backgroundColor: c.surfaceAlt,
              borderRadius: radius.control,
              padding: 3,
            }}>
            <Tap
              onPress={() => commit(String(Math.max(0, num - 1)))}
              disabled={num <= 0}
              style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}>
              <Icon as={MinusIcon} size={16} color={num <= 0 ? c.textFaint : c.text} />
            </Tap>
            <TextInput
              value={value}
              onChangeText={(next) => {
                if (next === '' || /^\d+$/.test(next)) commit(next);
              }}
              keyboardType="number-pad"
              placeholder="0"
              placeholderTextColor={c.textFaint}
              selectionColor={c.accent}
              style={{
                width: 54,
                textAlign: 'center',
                color: c.text,
                fontFamily: fontFamily.mono,
                fontSize: 17,
                fontWeight: '600',
                paddingVertical: 0,
              }}
            />
            <Tap
              onPress={() => commit(String(num + 1))}
              style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}>
              <Icon as={PlusIcon} size={16} color={c.text} />
            </Tap>
          </View>
        ) : null}

        {event.type === 'string' ? (
          <TextInput
            value={value}
            onChangeText={commit}
            placeholder="Add a note"
            placeholderTextColor={c.textFaint}
            selectionColor={c.accent}
            style={{
              width: 150,
              color: c.text,
              fontFamily: fontFamily.sans,
              fontSize: 15,
              backgroundColor: c.surfaceAlt,
              borderRadius: radius.control,
              paddingHorizontal: space.md,
              paddingVertical: 10,
            }}
          />
        ) : null}

        <Tap
          onPress={() =>
            router.push({ pathname: '/edit-event' as any, params: { id: String(event.id) } })
          }
          style={{ width: 34, height: 34, alignItems: 'center', justifyContent: 'center' }}>
          <Icon as={SlidersHorizontalIcon} size={15} color={c.textFaint} />
        </Tap>
      </View>
    </View>
  );

  // A yes/no row is easier to hit anywhere than on a small switch, so the whole
  // row toggles. Rows with their own text or number input do not, because a tap
  // there has to reach the field.
  return event.type === 'boolean' ? (
    <Tap onPress={() => commit(String(value !== 'true'))}>{Body}</Tap>
  ) : (
    Body
  );
}

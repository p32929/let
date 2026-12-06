import { Stack } from 'expo-router';
import * as React from 'react';
import { createEvent } from '@/db/operations/events';
import { useEventsStore } from '@/lib/stores/events-store';
import { EVENT_COLOR_DEFAULTS } from '@/lib/design/tokens';
import { EventForm, type EventFormValues } from '@/components/event-form';
import { goBack } from '@/lib/navigation';
import { logError } from '@/lib/error-tracker';

export default function AddEventScreen() {
  const { events, refreshEvents } = useEventsStore();
  // Start on a colour no event uses yet, so new events look different by default.
  const used = new Set(events.map((e) => e.color.toLowerCase()));
  const initial = React.useMemo<EventFormValues>(
    () => ({ name: '', type: 'boolean', unit: '', color: EVENT_COLOR_DEFAULTS.find((c) => !used.has(c)) ?? EVENT_COLOR_DEFAULTS[0] }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const handleSubmit = async (v: EventFormValues) => {
    try {
      await createEvent({ name: v.name, type: v.type, unit: v.type === 'number' ? v.unit || undefined : undefined, color: v.color });
      await refreshEvents();
      goBack();
    } catch (err) {
      logError(err as Error, { action: 'create-event' });
    }
  };

  return (
    <>
      <Stack.Screen options={{ title: 'New event', presentation: 'modal' }} />
      <EventForm initial={initial} submitLabel="Add event" onSubmit={handleSubmit} onCancel={goBack} />
    </>
  );
}

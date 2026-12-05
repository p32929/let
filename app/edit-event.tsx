import { Stack, useLocalSearchParams } from 'expo-router';
import * as React from 'react';
import { View } from 'react-native';
import { Trash2Icon } from 'lucide-react-native';
import { Icon } from '@/components/ui/icon';
import { T, Tap, useTheme, radius, space } from '@/lib/design/primitives';
import { updateEvent, deleteEvent, getEventValuesForDateRange } from '@/db/operations/events';
import { useEventsStore } from '@/lib/stores/events-store';
import { EventForm, type EventFormValues } from '@/components/event-form';
import { goBack } from '@/lib/navigation';
import { logError } from '@/lib/error-tracker';

export default function EditEventScreen() {
  const params = useLocalSearchParams<{ id: string }>();
  const eventId = params.id ? parseInt(params.id, 10) : NaN;
  const { events, loadEvents, refreshEvents, isLoading } = useEventsStore();
  const { c } = useTheme();
  const [answerCount, setAnswerCount] = React.useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const [deleting, setDeleting] = React.useState(false);

  // Opened directly (a link or a refreshed tab): load the events first instead
  // of navigating away before the app is ready.
  React.useEffect(() => {
    if (events.length === 0) void loadEvents();
  }, []);

  const event = events.find((e) => e.id === eventId);

  React.useEffect(() => {
    if (!event) return;
    getEventValuesForDateRange(event.id, '0000-01-01', '9999-12-31')
      .then((rows) => setAnswerCount(rows.length))
      .catch(() => setAnswerCount(0));
  }, [event?.id]);

  const initial = React.useMemo<EventFormValues | null>(
    () => (event ? { name: event.name, type: event.type, unit: event.unit ?? '', color: event.color } : null),
    [event?.id, event?.name, event?.type, event?.unit, event?.color]
  );

  if (!event || !initial) {
    return (
      <>
        <Stack.Screen options={{ title: 'Edit event', presentation: 'modal' }} />
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xl, backgroundColor: c.bg }}>
          <T variant="heading">{isLoading || events.length === 0 ? 'Loading…' : 'This event no longer exists'}</T>
          {!isLoading && events.length > 0 ? (
            <Tap onPress={goBack} style={{ marginTop: space.lg, padding: space.md }}>
              <T variant="bodyStrong" tone="accent">
                Go back
              </T>
            </Tap>
          ) : null}
        </View>
      </>
    );
  }

  const handleSubmit = async (v: EventFormValues) => {
    try {
      await updateEvent(event.id, {
        name: v.name,
        type: v.type,
        unit: v.type === 'number' ? v.unit : '',
        color: v.color,
      });
      await refreshEvents();
      goBack();
    } catch (err) {
      logError(err as Error, { action: 'update-event' });
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await deleteEvent(event.id);
      await refreshEvents();
      goBack();
    } catch (err) {
      logError(err as Error, { action: 'delete-event' });
      setDeleting(false);
    }
  };

  const deleteSection = (
    <View
      style={{
        padding: space.lg,
        borderRadius: radius.surface,
        borderWidth: 1,
        borderColor: c.line,
        backgroundColor: c.surface,
        gap: space.md,
      }}>
      <T variant="bodyStrong">Delete this event</T>
      <T variant="caption" tone="muted">
        {answerCount === null
          ? 'Removes the event and all its answers.'
          : `Removes the event and its ${answerCount} saved ${answerCount === 1 ? 'answer' : 'answers'}. This cannot be undone.`}
      </T>
      {confirmDelete ? (
        <View style={{ flexDirection: 'row', gap: space.md }}>
          <Tap
            onPress={() => setConfirmDelete(false)}
            style={{
              flex: 1,
              height: 46,
              borderRadius: radius.control,
              alignItems: 'center',
              justifyContent: 'center',
              borderWidth: 1,
              borderColor: c.line,
            }}>
            <T variant="bodyStrong">Keep it</T>
          </Tap>
          <Tap
            onPress={handleDelete}
            disabled={deleting}
            accessibilityRole="button"
            style={{
              flex: 1,
              height: 46,
              borderRadius: radius.control,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: c.negative,
            }}>
            <T variant="bodyStrong" style={{ color: '#FFFFFF' }}>
              {deleting ? 'Deleting…' : 'Yes, delete'}
            </T>
          </Tap>
        </View>
      ) : (
        <Tap
          onPress={() => setConfirmDelete(true)}
          accessibilityRole="button"
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: space.sm,
            height: 46,
            borderRadius: radius.control,
            borderWidth: 1,
            borderColor: c.negative,
          }}>
          <Icon as={Trash2Icon} size={16} color={c.negative} />
          <T variant="bodyStrong" tone="negative">
            Delete event
          </T>
        </Tap>
      )}
    </View>
  );

  return (
    <>
      <Stack.Screen options={{ title: 'Edit event', presentation: 'modal' }} />
      <EventForm
        initial={initial}
        submitLabel="Save changes"
        typeLocked={(answerCount ?? 0) > 0}
        onSubmit={handleSubmit}
        onCancel={goBack}
        footer={deleteSection}
      />
    </>
  );
}

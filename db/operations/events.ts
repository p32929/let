import { getDatabase } from '../sqlite/client';
import type { Event, EventValue, EventType } from '@/types/events';

/**
 * SQLite returns rows keyed by their literal column names (snake_case), but
 * the Event/EventValue types are camelCase. Selecting `*` therefore produced
 * rows whose `eventId`/`createdAt` were silently `undefined`, which broke
 * export and every dashboard aggregate. Always select through these aliases.
 */
const EVENT_COLUMNS =
  'id, name, type, unit, color, icon, "order", created_at AS createdAt, updated_at AS updatedAt';

const EVENT_VALUE_COLUMNS =
  'id, event_id AS eventId, date, value, timestamp, created_at AS createdAt, updated_at AS updatedAt';

// ==================== EVENT OPERATIONS ====================

export async function createEvent(data: {
  name: string;
  type: EventType;
  unit?: string;
  color?: string;
  icon?: string;
}): Promise<Event> {
  const db = await getDatabase();

  const now = new Date().toISOString();
  const result = await db.runAsync(
    `INSERT INTO events (name, type, unit, color, icon, "order", created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, (SELECT COALESCE(MAX("order"), -1) + 1 FROM events), ?, ?)`,
    [data.name, data.type, data.unit || null, data.color || '#3b82f6', data.icon || null, now, now]
  );

  const event = await db.getFirstAsync<Event>(`SELECT ${EVENT_COLUMNS} FROM events WHERE id = ?`, [
    result.lastInsertRowId,
  ]);

  if (!event) {
    throw new Error('Failed to create event');
  }

  return event;
}

export async function getEvents(): Promise<Event[]> {
  const db = await getDatabase();
  const events = await db.getAllAsync<Event>(
    `SELECT ${EVENT_COLUMNS} FROM events ORDER BY "order" ASC`
  );
  return events;
}

export async function getEventById(id: number): Promise<Event | null> {
  const db = await getDatabase();
  const event = await db.getFirstAsync<Event>(`SELECT ${EVENT_COLUMNS} FROM events WHERE id = ?`, [
    id,
  ]);
  return event || null;
}

export async function updateEvent(
  id: number,
  data: {
    name?: string;
    type?: EventType;
    unit?: string;
    color?: string;
    icon?: string;
  }
): Promise<Event> {
  const db = await getDatabase();

  const updates: string[] = [];
  const values: any[] = [];

  if (data.name !== undefined) {
    updates.push('name = ?');
    values.push(data.name);
  }
  if (data.type !== undefined) {
    updates.push('type = ?');
    values.push(data.type);
  }
  if (data.unit !== undefined) {
    updates.push('unit = ?');
    values.push(data.unit || null);
  }
  if (data.color !== undefined) {
    updates.push('color = ?');
    values.push(data.color);
  }
  if (data.icon !== undefined) {
    updates.push('icon = ?');
    values.push(data.icon || null);
  }

  updates.push('updated_at = CURRENT_TIMESTAMP');
  values.push(id);

  await db.runAsync(`UPDATE events SET ${updates.join(', ')} WHERE id = ?`, values);

  const event = await getEventById(id);
  if (!event) {
    throw new Error('Event not found after update');
  }

  return event;
}

export async function deleteEvent(id: number): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM events WHERE id = ?', [id]);
}

export async function reorderEvents(eventIds: number[]): Promise<void> {
  const db = await getDatabase();

  await db.withTransactionAsync(async () => {
    for (let i = 0; i < eventIds.length; i++) {
      await db.runAsync(
        'UPDATE events SET "order" = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        [i, eventIds[i]]
      );
    }
  });
}

// ==================== EVENT VALUE OPERATIONS ====================

export async function setEventValue(
  eventId: number,
  date: string,
  value: string
): Promise<EventValue> {
  const db = await getDatabase();

  const now = new Date().toISOString();
  // Use INSERT OR REPLACE to handle both insert and update
  await db.runAsync(
    `INSERT INTO event_values (event_id, date, value, timestamp, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(event_id, date)
     DO UPDATE SET value = ?, timestamp = ?, updated_at = ?`,
    [eventId, date, value, now, now, now, value, now, now]
  );

  const eventValue = await db.getFirstAsync<EventValue>(
    `SELECT ${EVENT_VALUE_COLUMNS} FROM event_values WHERE event_id = ? AND date = ?`,
    [eventId, date]
  );

  if (!eventValue) {
    throw new Error('Failed to set event value');
  }

  return eventValue;
}

export async function getEventValue(eventId: number, date: string): Promise<EventValue | null> {
  const db = await getDatabase();
  const eventValue = await db.getFirstAsync<EventValue>(
    `SELECT ${EVENT_VALUE_COLUMNS} FROM event_values WHERE event_id = ? AND date = ?`,
    [eventId, date]
  );
  return eventValue || null;
}

export async function getEventValuesForDateRange(
  eventId: number,
  startDate: string,
  endDate: string
): Promise<EventValue[]> {
  const db = await getDatabase();
  const values = await db.getAllAsync<EventValue>(
    `SELECT ${EVENT_VALUE_COLUMNS} FROM event_values WHERE event_id = ? AND date BETWEEN ? AND ? ORDER BY date ASC`,
    [eventId, startDate, endDate]
  );
  return values;
}

export async function getEventValuesForDateRangeComplete(
  eventId: number,
  startDate: string,
  endDate: string,
  eventType: 'boolean' | 'number' | 'string'
): Promise<EventValue[]> {
  const values = await getEventValuesForDateRange(eventId, startDate, endDate);

  const valuesByDate = new Map(values.map((v) => [v.date, v]));
  const completeValues: EventValue[] = [];

  // Generate all dates in range
  const start = new Date(startDate);
  const end = new Date(endDate);
  let currentDate = new Date(start);

  // Determine default value based on event type
  let defaultValue: string;
  if (eventType === 'boolean') {
    defaultValue = 'false';
  } else if (eventType === 'number') {
    defaultValue = '0';
  } else {
    defaultValue = ''; // string type
  }

  while (currentDate <= end) {
    const dateStr = currentDate.toISOString().split('T')[0];
    const existingValue = valuesByDate.get(dateStr);

    if (existingValue) {
      completeValues.push(existingValue);
    } else {
      // Create a placeholder entry for missing date with default value
      completeValues.push({
        id: -1, // Placeholder ID
        eventId,
        date: dateStr,
        value: defaultValue,
        timestamp: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    }

    currentDate.setDate(currentDate.getDate() + 1);
  }

  return completeValues;
}

export async function getEventValuesForDate(date: string): Promise<EventValue[]> {
  const db = await getDatabase();

  // If date is empty string, return all event values
  if (date === '') {
    const values = await db.getAllAsync<EventValue>(
      `SELECT ${EVENT_VALUE_COLUMNS} FROM event_values ORDER BY date DESC, event_id ASC`
    );
    return values;
  }

  const values = await db.getAllAsync<EventValue>(
    `SELECT ${EVENT_VALUE_COLUMNS} FROM event_values WHERE date = ? ORDER BY event_id ASC`,
    [date]
  );
  return values;
}

export async function getAllEventValues(): Promise<EventValue[]> {
  const db = await getDatabase();
  const values = await db.getAllAsync<EventValue>(
    `SELECT ${EVENT_VALUE_COLUMNS} FROM event_values ORDER BY date DESC, event_id ASC`
  );
  return values;
}

export async function deleteEventValue(eventId: number, date: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM event_values WHERE event_id = ? AND date = ?', [eventId, date]);
}

/**
 * Raw values for every event, with no synthesised rows.
 *
 * `getEventValuesForDateRangeComplete` back-fills absent dates with type
 * defaults, which is fine for drawing a chart but destroys statistics: it
 * makes "I didn't record this" indistinguishable from "this didn't happen"
 * and invents thousands of zeros for a user with a few weeks of data.
 * The prediction engine uses this instead and decides for itself what a gap
 * means (see lib/prediction/dataset.ts).
 */
export async function getObservedValues(startDate: string, endDate: string): Promise<EventValue[]> {
  const db = await getDatabase();
  return db.getAllAsync<EventValue>(
    `SELECT ${EVENT_VALUE_COLUMNS} FROM event_values
     WHERE date BETWEEN ? AND ?
     ORDER BY date ASC, event_id ASC`,
    [startDate, endDate]
  );
}

/** Earliest and latest dates that have any recorded value at all. */
export async function getObservedDateBounds(): Promise<{ first: string; last: string } | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ first: string | null; last: string | null }>(
    'SELECT MIN(date) AS first, MAX(date) AS last FROM event_values'
  );
  if (!row?.first || !row?.last) return null;
  return { first: row.first, last: row.last };
}

/**
 * Insert or update many values in one transaction.
 *
 * Writing values one statement at a time costs a round trip each; on the web
 * build, where SQLite runs in a worker over OPFS, that is what made loading
 * sample data take minutes. One transaction turns the same work into seconds.
 */
export async function setEventValuesBulk(
  rows: Array<{ eventId: number; date: string; value: string }>
): Promise<void> {
  if (rows.length === 0) return;
  const db = await getDatabase();
  const now = new Date().toISOString();

  await db.withTransactionAsync(async () => {
    for (const row of rows) {
      await db.runAsync(
        `INSERT INTO event_values (event_id, date, value, timestamp, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(event_id, date)
         DO UPDATE SET value = ?, timestamp = ?, updated_at = ?`,
        [row.eventId, row.date, row.value, now, now, now, row.value, now, now]
      );
    }
  });
}

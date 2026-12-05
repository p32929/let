import { createEvent, setEventValuesBulk } from '@/db/operations/events';
import { generateSampleRows, SAMPLE_EVENTS, SAMPLE_DATA_SUMMARY } from './sample-data-generator';

export { SAMPLE_DATA_SUMMARY, SAMPLE_EVENTS };

/** Creates the sample events and writes three months of simulated history. */
export async function addSampleData(onProgress?: (progress: number, message: string) => void) {
  onProgress?.(0, 'Creating events');

  const events = [];
  for (let i = 0; i < SAMPLE_EVENTS.length; i++) {
    events.push(await createEvent(SAMPLE_EVENTS[i]));
    onProgress?.(
      Math.floor(((i + 1) / SAMPLE_EVENTS.length) * 15),
      `Creating events ${i + 1}/${SAMPLE_EVENTS.length}`
    );
  }

  const rows = generateSampleRows(
    new Date(),
    events.map((e) => e.id)
  );
  onProgress?.(40, `Saving ${rows.length} entries`);

  const CHUNK = 150;
  for (let i = 0; i < rows.length; i += CHUNK) {
    await setEventValuesBulk(rows.slice(i, i + CHUNK));
    onProgress?.(40 + Math.floor(((i + CHUNK) / rows.length) * 60), 'Saving entries');
    await new Promise((r) => setTimeout(r, 0));
  }

  onProgress?.(100, 'Done');
  return { eventsCreated: events.length, dataPointsAdded: rows.length };
}

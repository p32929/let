import * as SQLite from 'expo-sqlite';

let db: SQLite.SQLiteDatabase | null = null;
let opening: Promise<SQLite.SQLiteDatabase> | null = null;

/**
 * Opens the database once. Screens ask for it at the same moment on start-up;
 * without the shared promise each would open its own copy, which the web
 * build's SQLite worker rejects ("bad parameter or other API misuse").
 */
export function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (db) return Promise.resolve(db);
  if (!opening) {
    opening = openAndPrepare().then(
      (opened) => {
        db = opened;
        return opened;
      },
      (err) => {
        opening = null;
        throw err;
      }
    );
  }
  return opening;
}

async function openAndPrepare(): Promise<SQLite.SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync('life-events.db');

  // Create tables if they don't exist. One statement per call: the web
  // build's SQLite rejects the blank text after a final ';' as "not a statement".
  const schema = [
    `CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      unit TEXT,
      color TEXT NOT NULL DEFAULT '#3b82f6',
      icon TEXT,
      "order" INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS event_values (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id INTEGER NOT NULL,
      date TEXT NOT NULL,
      value TEXT NOT NULL,
      timestamp TEXT DEFAULT (datetime('now')),
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (event_id) REFERENCES events (id) ON DELETE CASCADE,
      UNIQUE(event_id, date)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_event_values_event_id ON event_values(event_id)`,
    `CREATE INDEX IF NOT EXISTS idx_event_values_date ON event_values(date)`,
    `CREATE INDEX IF NOT EXISTS idx_events_order ON events("order")`,
  ];
  for (const statement of schema) await db.execAsync(statement);

  // Blank rows are not answers (older versions could leave them behind).
  await db.runAsync("DELETE FROM event_values WHERE TRIM(value) = ''");

  return db;
}

export async function closeDatabase() {
  if (db) {
    await db.closeAsync();
    db = null;
    opening = null;
  }
}

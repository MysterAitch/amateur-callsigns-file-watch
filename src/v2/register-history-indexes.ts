/**
 * The indexes on register_history, the same in both query databases.
 */

import { type DatabaseSync } from 'node:sqlite';

export function indexRegisterHistory(db: DatabaseSync): void {
  // Joining a table to this one takes a callsign and a list together. With an
  // index on each alone, SQLite uses the list's, and reads the whole list again
  // for every row of the other table.
  db.exec('CREATE INDEX idx_register_history_callsign ON register_history("callsign", "dataset")');
  db.exec('CREATE INDEX idx_register_history_cleaned ON register_history("cleaned")');
  // The data browser on an entry's page reads one publication at a time.
  db.exec('CREATE INDEX idx_register_history_dataset ON register_history("dataset")');
}

// A table or column name as it must be written in SQL, for SQLite and DuckDB
// alike. Names come from the headers of files other people publish, so any text
// has to stay a name: a double quote inside one would otherwise end it, and the
// rest of the header would be run as SQL.
export function sqlIdentifier(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

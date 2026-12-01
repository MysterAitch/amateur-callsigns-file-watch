// Text from the fetch host's checkout, made safe to show on a terminal, write to
// the log, or send in a notification. Whoever controls the service user controls
// what is in those files, and the reader is an administrator. No imports: the
// host status command uses this before anything is installed.

const MAX_LENGTH = 200;

// One line, with no control, formatting, or line-breaking characters, and no
// longer than `maxLength` (an ellipsis marks where it was cut).
export function cleanText(text: string, maxLength: number = MAX_LENGTH): string {
  const line = text.replace(/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]+/gu, ' ').trim();
  if (line.length <= maxLength) return line;
  // Half of a character left by the cut is dropped with the rest of it.
  return `${line.slice(0, maxLength).replace(/\p{Cs}$/u, '')}...`;
}

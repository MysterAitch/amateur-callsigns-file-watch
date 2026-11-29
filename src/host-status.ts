#!/usr/bin/env node

/**
 * Host status: the facts an operator of the fetch host needs. The README section
 * "Check the host and install updates" shows how to run it, as the service user.
 *
 * It only reads files: it starts no process, opens no connection (so nothing
 * reaches Ofcom, ntfy, or Healthchecks), and writes nothing. `.env` is never
 * read. The report itself is in host-status-report.ts, loaded only after the
 * refusal below.
 */

// Refused as root because this checkout is writable by the service user, and
// whatever is in it would run with root's rights. This is guidance, not
// protection: anybody able to change this file can remove it. The protection is
// the operator running it as the service user in the first place.
const EXIT_REFUSED = 3;

if (process.getuid?.() === 0) {
  console.error(
    'Not run as root: the service user can change these files. Run it as the service user, ' +
    'as the README section "Check the host and install updates" shows.',
  );
  process.exitCode = EXIT_REFUSED;
} else {
  const { printHostStatus } = await import('./host-status-report.ts');
  printHostStatus();
}

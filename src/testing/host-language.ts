import { vi } from 'vitest';

/**
 * Makes `localeCompare` sort as it does on a host set to the given language,
 * where the call names none itself. Node takes the host's language once, at
 * start-up, so a test cannot change it any other way. Danish is the telling one:
 * it reads `aa` as a letter that comes after `z`, so M0AAB sorts after M0ZZZ.
 *
 * Undone by `vi.restoreAllMocks()`.
 */
export function sortAsOnAHostSetTo(language: string): void {
  vi.spyOn(String.prototype, 'localeCompare').mockImplementation(function (this: unknown, that, locales, options) {
    return new Intl.Collator(locales ?? language, options).compare(String(this), that);
  });
}

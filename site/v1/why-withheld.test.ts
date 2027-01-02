// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import { parse } from 'csv-parse/sync';
import { assertNonEmpty } from '../../src/testing/non-vacuity.ts';
import { whyWithheld } from './callsign-sections.js';

// What a callsign's page says of why Ofcom withholds its suffix. Ofcom has given
// a reason for Q codes and for SOS. For the rest, the page says whose reading it
// is, or that we have found no reason. Test names follow
// Subject_Scenario_Outcome.

describe('why a suffix is withheld', { tags: ['unit'] }, () => {
  it.each([
    ['QQQ', 'Q codes are three-letter codes with a set meaning, such as QSL. Ofcom says its licensing system does not allow them as suffixes.'],
    ['SOS', 'Ofcom gives SOS as an example of a signal that callsigns must not be confused with.'],
    ['CFM', 'CFM is also an ITU operating abbreviation (“Confirm”), which may be why.'],
    ['ZQQ', 'Every suffix from ZAA to ZZZ is on the list. We have found no reason from Ofcom.'],
    ['TQQ', 'We have found no reason from Ofcom for withholding TQQ.'],
  ])('WhyWithheld_For%s_SaysWhatIsKnown', (suffix, said) => {
    expect(whyWithheld(suffix)).toBe(said);
  });

  it('WhyWithheld_ForASuffixThatOnlyHoldsACodeOrStartsAsOne_TakesItForNone', () => {
    // A name of a property every object has must not read as an abbreviation.
    for (const suffix of ['TQ', 'QQ', 'ZQ', 'TSOS', 'CF', 'constructor']) {
      expect(whyWithheld(suffix), suffix).toBe(`We have found no reason from Ofcom for withholding ${suffix}.`);
    }
  });
});

describe('why each suffix on the lists is withheld', { tags: ['data-validity'] }, () => {
  const rows = (file: string): Record<string, string>[] => parse(fs.readFileSync(`reference-data/${file}`, 'utf8'), { columns: true });

  it('WhyWithheld_ForEverySuffixOnTheLists_AgreesWithTheTableOfReasons', () => {
    // The table of reasons is made from Ofcom's letter and the ITU document.
    const kinds = new Map(rows('forbidden-suffix-rationale.csv').map((r) => [r.suffix, r.category]));
    const expected = (suffix: string): RegExp => {
      switch (kinds.get(suffix)) {
        case 'itu-q-code': return /^Q codes are/;
        case 'itu-signal-confusion': return /^Ofcom gives [A-Z]{3} as an example/;
        case 'itu-operational-abbreviation': return /^[A-Z]{3} is also an ITU operating abbreviation \(“[A-Z][^”]+”\), which may be why\.$/;
        case undefined: return suffix.startsWith('Z') ? /^Every suffix from ZAA to ZZZ/ : /^We have found no reason from Ofcom for withholding [A-Z]{3}\.$/;
        default: throw new Error(`${suffix} has a kind of reason the page does not know: ${kinds.get(suffix)}`);
      }
    };
    const suffixes = assertNonEmpty(rows('forbidden-suffixes.csv').map((r) => r.suffix), 'suffixes Ofcom has withheld');
    expect(suffixes.filter((suffix) => !expected(suffix).test(whyWithheld(suffix)))).toEqual([]);
    expect(suffixes.filter((suffix) => suffix.startsWith('Z'))).toHaveLength(26 * 26);
  });
});

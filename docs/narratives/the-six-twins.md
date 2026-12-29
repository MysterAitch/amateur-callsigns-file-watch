# The six twins: one callsign, two register rows

*A data narrative — one finding in the amateur-callsign mirror, walked from the
first surprise to a labelled, testable hypothesis. It is a story about
record-keeping mechanics, not about the people who hold these callsigns.*

> **Read this as an account of the publications held at 23 June 2026.** Its
> counts and statuses are those of the snapshots named beside them, and unless
> one is named, of [2026-06-23](../../archive/2026-06-23/raw.csv). Two things
> are later. The table of every snapshot covers those held at 29 December 2026.
> What the publication of [2026-09-22](../../archive/2026-09-22/raw.csv) adds is in
> [Follow-up: what the 2026-09-22 publication shows](#follow-up-what-the-2026-09-22-publication-shows).
>
> **Corrected 29 December 2026.** This page said that the same six pairs were in
> every snapshot checked. It had checked four. They are in six of the nine now
> held, and in the other three some of the rows are missing.

Every claim below carries one of three tags — **[observed]**, **[derived]**,
or **[hypothesis]** — so you can tell at a glance what kind of statement it is
and check it yourself. Select any tag to see its full definition in the
[glossary](https://mysteraitch.github.io/amateur-callsigns-file-watch/v0/glossary.html#epistemics).

The numbers here were re-checked against the archived data before publication.
Where a count appears, the file and the rule that produces it are given, so the
figure can be regenerated rather than taken on trust.

---

## Summary

Ofcom's open-data callsign export occasionally contains **two rows for what is,
after cleaning, the same callsign** — for example a row for `G6FMU` and a
separate row for `G6 FMU`, with an embedded space. Reduce both to the register's
own cleaned key and they collide on `G6FMU`.

**[observed]** In the 23 June 2026 snapshot there are **six** such cleaned-key groups
(twelve rows in total). The **same six callsigns** are pairs in six of the nine
snapshots tabulated below, from 30 May 2022 to 24 December 2026. In the other three,
one row or both of some pairs is missing. These are long-lived features of the
published register, not one-off noise.

**[derived]** In most of these pairs the *oddly-shaped* member — the one carrying an
embedded space, an invisible character, or a stray hyphen — is the one holding
the **active licence**, while the clean, ordinary-looking form sits **parked**
in the register's reservation pool. That inverts the naive expectation that the
tidy form would be the "real" one.

**[hypothesis]** One recorded explanation — clearly a hypothesis, not a finding — is
that the malformed row may be the genuinely-issued licence, with the clean
canonical form deliberately held back to stop it being handed out twice. The
23 June 2026 snapshot is consistent with this for two of the three UK pairs; the
third, `G6FMU`, is the interesting exception.

The mirror does not pick a winner. Both rows are always kept and the
disagreement is surfaced, never silently resolved. This narrative is about how
the record behaves — the rows are treated as data about callsigns, and the
hypothesis is framed for verification, not as an allegation about any licensee.

---

## What a "cleaned-key twin" is

A callsign as printed can carry characters that are not part of the callsign
itself: a stray space, a non-breaking space that looks identical to an ordinary
one, a placeholder `#`, or a hyphen. To compare callsigns reliably, the mirror
reduces each one to a **cleaned key**: upper-case it and drop everything that is
not a letter, a digit, or a `/`.

**[observed]** The exact rule lives in
[`src/sources/ofcom-amateur/components.ts`](../../src/sources/ofcom-amateur/components.ts):

```js
callsign.toUpperCase().replace(/[^A-Z0-9/]/g, '')
```

So `G6 FMU`, `G6FMU`, and a `G6FMU` followed by an invisible non-breaking space
all clean to the single key `G6FMU`. A **cleaned-key twin** is what you get when
two *different* raw tokens in the same snapshot clean to the *same* key: one
underlying callsign, written two ways, appearing as two rows. (See the glossary
entry for [Cleaned](https://mysteraitch.github.io/amateur-callsigns-file-watch/v0/glossary.html#cleaned).)

---

## How the mirror noticed them

The mirror builds one page per callsign, and to do that it groups every row by
its cleaned key. Grouping is exactly where twins reveal themselves: two rows
falling into one group is the signal.

You can reproduce the whole grouping in a few lines. Reading
[`archive/2026-06-23/normalised.csv`](../../archive/2026-06-23/normalised.csv)
(158,318 data rows), cleaning each `callsign` field with the rule above, and
keeping the keys that occur more than once yields:

| cleaned key | raw tokens (status in this snapshot) |
|---|---|
| `G6FMU`    | `G6FMU` — Available · `G6 FMU` — Allocated (Full) |
| `G7IWE`    | `G7IWE` — Reserved (Full) · `G7IWE`+`U+00A0` — Allocated (Full) |
| `G0TQK`    | `G0TQK` — Reserved · `G0TQK`+`U+00A0` — Reserved (Full) |
| `M/EI8DJ`  | `M/EI8DJ` — Reserved · `M/EI-8-DJ` — Reserved |
| `M/PT2FM`  | `M/PT2FM` — Reserved · `M/#PT2FM` — Reserved |
| `M/VK4VGK` | `M/VK4VGK` — Reserved · `M/#VK4VGK` — Reserved |

**[observed]** Six groups, twelve rows. Of these, **two disagree on status** in this
snapshot — `G6FMU` and `G7IWE` — while the other four now agree (though, as
below, they do not all agree on the licence *product*).

The odd character in each pair is worth naming precisely, because some of them
are invisible:

**[observed]**

- `G6 FMU` — an ordinary **space** (`U+0020`) sitting inside the callsign.
- `G7IWE` and `G0TQK` — a trailing **non-breaking space** (`U+00A0`), which
  looks exactly like a normal space but is a distinct character. The mirror has a
  whole explainer on why these matter:
  [invisible characters](https://mysteraitch.github.io/amateur-callsigns-file-watch/v0/invisible-characters.html).
- `M/#PT2FM`, `M/#VK4VGK` — a `#` (`U+0023`), the reciprocal/visitor placeholder
  notation, sitting mid-token.
- `M/EI-8-DJ` — stray **hyphens** (`U+002D`).

This is not an artefact of the mirror's processing. **[observed]** Both `G6FMU` rows
are present verbatim in Ofcom's own export,
[`archive/2026-06-23/raw.csv`](../../archive/2026-06-23/raw.csv) — the lines
begin `G6FMU,,Available,…` and `G6 FMU,Amateur Full Radio Licence,Allocated,…`.
The twin is in the source, not introduced downstream.

---

## What the data shows

### They persist for years, with gaps

**[observed]** The same grouping, over every open-data snapshot held at 29 December
2026 except the two partial lists of 1,074 rows, which have no pairs. A pair is two
*different* tokens on one cleaned key:

| snapshot | pairs | of which disagree on status | of the six, not a pair | other pairs |
|---|---:|---:|---|---|
| [2022-05-30](../../archive/2022-05-30/normalised.csv) | 6 | 5 | none | none |
| [2023-02-20](../../archive/2023-02-20/normalised.csv) | 6 | 5 | none | none |
| [2025-04-08](../../archive/2025-04-08/normalised.csv) | 7 | 5 | none | `M/MKG4BZB` |
| [2025-06-04](../../archive/2025-06-04/normalised.csv) | 4 | 3 | `G6FMU`, `G7IWE`, `G0TQK` | `M/MKG4BZB` |
| [2025-11-11](../../archive/2025-11-11/normalised.csv) | 3 | 2 | `G7IWE`, `M/EI8DJ`, `M/PT2FM`, `M/VK4VGK` | `20MVL` |
| [2026-01-14](../../archive/2026-01-14/normalised.csv) | 3 | 2 | `G7IWE`, `M/EI8DJ`, `M/PT2FM`, `M/VK4VGK` | `20MVL` |
| [2026-06-23](../../archive/2026-06-23/normalised.csv) | 6 | 2 | none | none |
| [2026-09-22](../../archive/2026-09-22/raw.csv) | 8 | 3 | none | `M/MKG4BZB`, `20MVL` |
| [2026-12-24](../../archive/2026-12-24/raw.csv) | 7 | 3 | none | `20MVL` |

**[observed]** Where one of the six is not a pair, the missing rows have something
in common:

- **2025-06-04** is missing one row each of `G6FMU`, `G7IWE`, and `G0TQK`. All three
  rows had no licence product in 2025-04-08, and this snapshot is recorded as
  leaving out rows with none.
- **2025-11-11 and 2026-01-14** are missing the same five rows: the ordinary forms of
  `G7IWE`, `M/EI8DJ`, and `M/PT2FM`, and both forms of `M/VK4VGK`. All five were
  `Allocated` when last listed, in 2025-06-04, and are `Reserved` when next listed,
  in 2026-06-23. Nothing held says why they were left out in between.

**[derived]** A row missing from one snapshot can be back in a later one, so a pair
that is not there has not necessarily been tidied away. The population is small: twin rows are the rare exception across
~158,000 rows, and the members are a handful of individual callsigns rather than
a systemic pattern.

### The odd form usually holds the live licence

**[observed]** Take the five groups that pair one ordinary-shaped token with one
oddly-shaped one (`G0TQK`, `G6FMU`, `G7IWE`, `M/EI8DJ`, and `M/MKG4BZB`, a pair
in three of the nine). In **four of the five**, the oddly-shaped token is the one
carrying the more active status (`Allocated`) in at least one snapshot, and never
the less active one —
`G0TQK`, `G6FMU`, `G7IWE`, `M/MKG4BZB`. Only `M/EI8DJ` runs the other way: there
the ordinary-shaped `M/EI8DJ` is the allocated one and the hyphenated form is
reserved.

**[derived]** So `G6FMU`'s shape — the non-standard token holding the live licence,
the clean form sitting available — is the *typical* case in this small
population, not a curiosity. (The remaining two groups, `M/PT2FM` and
`M/VK4VGK`, pair two *differently-formatted but both expected* reciprocal
notations — the plain visitor form and the `#`-placeholder form — rather than one
tidy and one malformed, so they are not part of this normal-vs-odd count.)

### The state is not frozen — read it fresh per snapshot

**[observed]** `G0TQK` illustrates why a single reading is not enough. In the
snapshots up to 4 June 2025 its non-breaking-space twin is `Allocated`; from
11 November 2025 **both** rows read `Reserved` — but the twin still carries the
`Amateur Full Radio Licence` product while the bare form carries none. The status
agrees; the attributes do not.

**[observed]** Timestamps shift too. `G6FMU`'s allocated row was the *older*-dated of
the pair at 2023-02-20 (modified 2017-02-21, against the available row's
2021-05-12), yet by 2025-04-08 it had been touched again (2024-03-20) and become
the *newer* one. Any "most recently modified" reading has to be taken per
snapshot, not assumed to hold.

**[observed]** A caution on dates: in the 23 June 2026 snapshot the modification date
is populated for **exactly the 105,332 `Allocated` rows and no others** — every
`Reserved` and `Available` row in that snapshot is undated. So an undated pool twin is a
characteristic of how that export is populated, **not** evidence that the row is stale. And the
30 May 2022 snapshot carries **no** modification dates at all (zero of 151,152
rows), a whole-snapshot gap. Absence of a date is not absence of currency.

---

## The hypothesis (recorded, not asserted)

**[hypothesis]** A single mechanism would tie the typical shape together: the malformed
row may be the **actually-issued** licence, entered under a slightly-mangled
callsign, with the register's clean canonical form deliberately parked as
`Reserved` so the same callsign cannot be issued a second time. Under that
reading the odd twin is "the licence" and the tidy twin is "the guard".

**[observed]** The 23 June 2026 snapshot's own statuses are consistent with this for two of
the three UK pairs, and pointedly *not* for the third:

- [`G7IWE`](https://mysteraitch.github.io/amateur-callsigns-file-watch/callsign.html?c=G7IWE)
  — the clean form is `Reserved`; the non-breaking-space twin is `Allocated`
  with a Full licence. The strongest match.
- [`G0TQK`](https://mysteraitch.github.io/amateur-callsigns-file-watch/callsign.html?c=G0TQK)
  — the clean form is `Reserved`; the twin carries the Full-licence attributes.
- [`G6FMU`](https://mysteraitch.github.io/amateur-callsigns-file-watch/callsign.html?c=G6FMU)
  — **the exception**: the clean form reads `Available` — i.e. apparently
  issuable — while the embedded-space twin holds an active Full licence. If the
  hypothesis held here, this would be a *missed* protection rather than a
  deliberate one.

**[derived]** `M/EI8DJ` is treated separately: both its rows are `Reserved` and the
odd member is a reciprocal-format variant (the hyphenated `M/EI-8-DJ`), so it
looks like a different mechanism — a formatting variant of a reserved
reciprocal callsign — rather than the issued-under-a-malformed-key pattern.

**What would verify it.** **[hypothesis]** The decisive evidence lies outside the
mirror's holdings: what the official callsign-application or availability check
reports for a clean canonical form whose malformed twin is allocated — in
particular, whether that check strips whitespace before deciding a callsign is
free. The `G6FMU` case (clean form marked `Available`) is the most informative
place to look. This is an avenue for checking the record-keeping mechanics, and
is framed as such — an observation about published data and a question about
process, not a claim about any individual.

---

## Follow-up: what the 2026-09-22 publication shows

*Added November 2026. Apart from the table of every snapshot and what is said
from it, everything above this heading describes the snapshots held up to
2026-06-23. This section adds the next one.*

**[observed]** Grouping
[`archive/2026-09-22/raw.csv`](../../archive/2026-09-22/raw.csv) (163,342 data
rows) by cleaned key gives **eight** groups of more than one row, sixteen rows
in total, of which **three** disagree on status. No `normalised.csv` is
committed for this publication, so the grouping is over the `Callsign` column
of the raw file. No raw callsign occurs twice in it, so every one of the eight
is a pair of *different* tokens, as the six are.

**[observed]** The six pairs above are all present, and each of their twelve
rows carries the same status and the same product as in 2026-06-23. The
hypothesis section therefore reads the same against September as against
June: `G7IWE` and `G0TQK` as described, `G6FMU` still the exception, its clean
form `Available` beside an `Allocated` embedded-space twin.

**[observed]** The two further pairs:

| cleaned key | raw tokens (status in 2026-09-22) | seen before as a pair |
|---|---|---|
| `M/MKG4BZB` | `M/MKG4BZB`: Reserved · `M/M#KG4BZB`: Reserved | 2025-04-08 and 2025-06-04, where the `#` form was `Allocated` |
| `20MVL` | `20MVL`: Reserved · `2#0MVL`: no status | 2025-11-11 and 2026-01-14, with the same statuses |

**[observed]** `M/MKG4BZB` comes and goes. In
2026-06-23 neither of its tokens is listed; in 2026-09-22 both are, and both
read `Reserved`. That bears on the "four of the five" count above, which
includes this group on the strength of 2025-04-08, where its `#` form was
`Allocated`: in September neither of its rows is. The other three counted
there (`G0TQK`, `G6FMU`, `G7IWE`) are as they were in June. The
`20MVL` pair is the third to disagree on status, and it disagrees in a way
none of the six does: one row is `Reserved` and the other states no status at
all. `2#0MVL` is one of the blank-status callsigns followed in
["The vanished cohort"](the-vanished-cohort.md), which is absent from
2026-06-23 and listed again here.

**[observed]** Two of the snapshots need a distinction the six never
raised. 2025-11-11 repeats 213 raw callsigns exactly, and 2026-01-14 repeats
194: the same token on two or three rows, every one `Allocated`. Applying the
grouping rule as written counts those too (216 and 197 groups). They are one
token listed more than once, not twins: a twin is two *different* tokens that
clean to one key. Neither 2026-06-23 nor 2026-09-22 repeats any raw callsign.

**[observed]** The table of every snapshot also sets one group aside in
2022-05-30 and in 2023-02-20. Rows whose callsign
field is empty, or holds no letter or digit, all clean to the empty key, so
the rule as written reports a seventh group in each of those two vintages:
five such rows in 2022-05-30 and three in 2023-02-20. The table's counts are
of groups with a non-empty key, and so is every count in this section.

**[observed]** Two cautions from above read differently against September.
The first is the odd characters. In `archive/2026-09-22/raw.csv` the
non-breaking space after `G7IWE` and `G0TQK` is the single byte `A0`, and the
file has no byte-order mark; 2026-06-23 carries the same character as the
two-byte UTF-8 sequence `C2 A0`. Read as UTF-8, the September byte comes out
as a replacement character, not as `U+00A0`. The cleaning rule drops it
either way, so the grouping is unaffected, but confirming *which* character
it is means reading the bytes.

**[observed]** The second is the dates. The "exactly the `Allocated` rows and
no others" pattern holds in all three earlier vintages that carry the
licence-version modification date, and first breaks in 2026-09-22:

| vintage | `Allocated` rows dated | other rows dated |
|---|---:|---:|
| 2025-11-11 | 105,716 of 105,716 | 0 of 54,179 |
| 2026-01-14 | 96,155 of 96,155 | 0 of 50,262 |
| 2026-06-23 | 105,332 of 105,332 | 0 of 52,986 |
| 2026-09-22 | 105,314 of 105,315 | 6 of 58,027 |

The six dated rows in 2026-09-22 are all `Reserved` (6 of 57,420); none of
its 592 `Available` rows or its 15 rows with no status carries the date. So
"every `Reserved` and `Available` row is undated" is true of the three
earlier vintages and not of September, and nothing held here says whether it
was ever intended. To re-run a row of the table (column 7 of
`normalised.csv`; for 2026-09-22, column 5 of `raw.csv`):

```
awk -F, 'NR > 1 { n[$3]++; if ($7 != "") d[$3]++ } END { for (s in n) print s, d[s] + 0, "of", n[s] }' archive/2025-11-11/normalised.csv
```

**[derived]** Eight pairs across 163,342 rows leaves the conclusion below
where it was: twin rows are the rare exception. What September changes is the
word "six", which is a count of the 2026-06-23 snapshot, not a fixed
membership.

To re-run the September grouping against the committed file:

```
node -e "
const rows = require('fs').readFileSync('archive/2026-09-22/raw.csv', 'latin1')
  .split(/\r?\n/).slice(1).filter(Boolean).map(line => line.split(','));
const groups = new Map();
for (const row of rows) {
  const key = row[0].toUpperCase().replace(/[^A-Z0-9/]/g, '');
  groups.set(key, [...(groups.get(key) || []), row]);
}
for (const [key, members] of groups) {
  if (members.length > 1) {
    console.log(key, members.map(r => JSON.stringify(r[0]) + ' ' + (r[2] || '(no status)')).join(' | '));
  }
}
"
```

It prints eight lines, one per group. The file holds no quoted fields, so
splitting on commas is safe for it; `latin1` is what turns the byte `A0` into
`U+00A0`.

---

## How the record handles it today

**[observed]** Nothing here is dropped, merged, or resolved to a winner:

- The per-callsign page marks a dataset where a cleaned form's statuses disagree
  and shows the note *"listed more than once — statuses disagree … both are kept;
  neither is picked as the winner."* Each raw row is shown verbatim.
- The [Ledger](https://mysteraitch.github.io/amateur-callsigns-file-watch/v0/ledger.html?c=G6FMU)
  raises its own `co-temporal-status-divergence` flag for the same effect — *"the
  raw variants disagree on status. The register shows both."*
- The reasoning behind keeping both, and how the mirror records this kind of
  within-snapshot conflict, is set out on the
  [fidelity deep-dive](https://mysteraitch.github.io/amateur-callsigns-file-watch/v0/fidelity.html#consistency).

**[derived]** The verdict the counts support is a light-touch one: six twins across
~158,000 rows, and never more than eight in any snapshot, is duplication as the
rare exception.
No data-model change is warranted — the raw rows stay distinct, and the conflict
is surfaced independently in two places with no silent resolution.

---

## Reproduce this yourself

Every count of pairs above comes from grouping a snapshot's `normalised.csv` by
the cleaned key (`raw.csv` for the two latest tabulated, which have no
`normalised.csv`). In short: read the file, apply
`callsign.toUpperCase().replace(/[^A-Z0-9/]/g, '')` to the `callsign` column,
and keep the keys that hold more than one *different* token. Set aside the empty
key, which every row without a letter or digit in its callsign falls on. A
token that is simply listed twice is one token, not a pair. The odd characters are easiest to
see by printing each token's Unicode code points — that is how the `U+00A0`,
`U+0023`, and `U+002D` above were confirmed. The raw, verbatim source rows sit
alongside in each snapshot's `raw.csv`.

---

## Provenance and related threads

- The quantification, the normality and recency analysis, the treatment survey,
  and the recorded hypothesis: **issue #467**
  ([thread](https://github.com/MysterAitch/amateur-callsigns-file-watch/issues/467)).
- This narrative form: **issue #292**
  ([tracker](https://github.com/MysterAitch/amateur-callsigns-file-watch/issues/292)).
- The recency/normality annotation refinement for conflict display: **issue #633**.

*Observations were re-derived from the archived snapshots for this write-up, up
to 2026-06-23, with 2026-09-22 added in the follow-up section and the table of
every snapshot re-counted on 29 December 2026. The statuses,
dates and tokens quoted are those published by the source; they change
between snapshots and should be read fresh from the per-callsign pages linked
above.*

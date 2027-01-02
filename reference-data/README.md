# Reference data

Small, hand-curated datasets distilling authoritative sources into
machine-readable form, for use by converters, statistics, and analyses
(callsign component parsing and flags — normalised schema v2, issue #51).

These are **inputs**, not derivatives: they are maintained by hand, reviewed
like code, and live outside `archive/` and the golden-master lanes. Changing
a row here is a reviewed code change; the next sweep then re-derives whatever
depends on it.

**Provenance policy for this directory**: every dataset here derives
exclusively from sources whose authorship and shareability are unambiguous —
Ofcom publications (© Ofcom, reproduced with acknowledgement per Ofcom's
terms of use), Ofcom FOI disclosures, and the ITU call-sign-series table
(© ITU). Community-derived reference material (series issue-date histories,
club conventions) is deliberately **excluded** from this directory and will
be proposed separately, where faithfulness to the original authors and
shareability can be reviewed on their own merits. (The one narrow exception is
`prefix-formats.csv`'s `introduced` column — a single regulator-anchored
introduction month per recently-introduced series; see that file's section
below for the sourcing rationale.)

One further source sits on the **cite-don't-copy** footing the ITU table
already establishes: the RSGB Special Contest Calls table
(`rsgb-special-contest-calls.csv`). Its source page is largely RSGB-authored
prose (eligibility rules, contest lists, an FAQ) which is copyrightable and is
**never reproduced** — only the uncopyrightable three-column factual layer (the
SCC-code → base-call → status enumeration) is extracted, cited by URL and fetch
date. That is the same distinction the ITU inclusion rests on (an uncopyrightable
factual table, cited, not the surrounding authored material), which is why it
belongs here and the excluded community-derived material above does not.

**Carve-out — `publishers.json`**: this file is the one exception, and
deliberately so. It is not *distilled source data* at all — it holds no
callsigns, allocations or facts drawn from any source. It is project-authored
metadata **about** the sources: who originates, archives, aggregates or hosts
the material the mirror holds, and under what terms it may be republished. The
Ofcom/ITU-only rule governs data lifted *from* a source; it does not govern the
project's own description *of* those sources, which necessarily names
community and third-party bodies (WhatDoTheyKnow, the Internet Archive, RSGB,
Wikipedia). It lives here because it is a hand-curated, code-reviewed
vocabulary consumed like the others (a typed reader plus a validator), not
because it distils an authoritative dataset. Its own provenance discipline is
different in kind: the licence statements it makes are **public claims about
other parties' terms**, so each entry cites the governing terms it relies on
(`licenceUrl`), and a basis that has not been established is recorded as
`unverified` rather than asserted (fail-honest). A publisher entry's
`licenceBasis`/`licenceStatement` is the **default/typical** basis, not a
blanket claim over its whole catalogue: licensing is publication-specific —
current publications may carry one licence while historical ones carry another
— so each dataset/publication may override the default with its own basis (the
per-publication licence fields land in a later increment). Increment 1 of #618.

## Datasets

### `rsl.csv` — Regional Secondary Locators

One row per RSL letter. `scope` is `all` (any licence) or `full-club-only`.
Since the 2023–2025 licensing review RSLs are optional except for
Intermediate stations retaining a `2`-format callsign.

Source: Ofcom, *Amateur radio guidance* (updated 14 October 2025), §5.7
Table 2, <https://www.ofcom.org.uk/siteassets/resources/documents/manage-your-licence/amateur/amateur_radio_licence_guidance_for_licensees.pdf>;
the England-`E` extension: Ofcom, *Statement: updating the amateur radio
licensing framework* (11 December 2023), Q4 decision.

### `temporary-letters.csv` — letters that could be used for a time

Letters that could be used in a regional letter's place for a set period.
They are not regional letters, so they are **not** in `rsl.csv`, and a callsign
carrying one is still flagged `unknown-rsl`; the build refuses a letter that
appears in both files. The lookup page uses this table only to say, of such a
letter, what a named body records about it.

One row is one occasion, so a letter used on several occasions has several
rows, shown in the file's order. Columns:

- `letter` — one capital letter.
- `occasion`, `period` — as the page will say them ("for {occasion}",
  "in {period}"), in the source's own terms. Give no day the source does not.
- `notice_of_variation` — `required`, `not-required`, or `not-stated`. Use
  `not-stated` when the sources are silent: the page then says nothing.
- `recorded_by` — the body whose pages record it, as the sentence's subject
  ("The RSGB").
- A body outside the UK is named as one: where `recorded_by` is not a UK
  body, its country follows its name in brackets ("The ARRL (United
  States)"), so the page cannot be read as a UK body's account. A longer
  form that spelt out the name and said it was writing about UK callsigns
  was tried and dropped: the attribution ran longer than the fact.
- `sources` — one or more `https` addresses, separated by spaces. A row
  without one is refused. They are not sent to the lookup page; the Anatomy
  page's table links to each.
- `scope` — who could use the letter, as words to follow "in callsigns"
  ("by licensees with a main station address in Scotland"). Empty unless a
  source limits it; left empty, the page says nothing of who.
- `example` — an example callsign, only where a source gives one. The build
  refuses one that does not carry the row's letter second.
- `further` — pages that add something the row does not say, such as how
  many took the letter up, as `https` addresses separated by spaces. The
  row does not rest on them, and the build refuses one that is already in
  `sources`. The Anatomy page links to each after "More:", in words that say
  what it adds. A page that only repeats the sources is not listed. Club
  Log's count of about 2,600 notices for the Diamond Jubilee is a total; a
  2013 copy of the same page gave 1,910, as the count up to 30 April 2012.

The Anatomy page's table of temporary RSLs is written into that page so it
reads without script, and a test holds it to this file row for row
(`src/ci/anatomy-temporary-letters.test.ts`): a row is added to both or the
build fails.

Where each row comes from, all read through a fetch on 26 and 27 December
2026:

- Ofcom, *Helping the amateur radio community to celebrate the Platinum
  Jubilee* (26 May 2022, updated 16 March 2023): `Q` for the Platinum Jubilee
  "throughout June", with a notice of variation; and, as earlier occasions,
  `R` in 2011 and 2018 for two royal weddings and `O` in 2012 for the Olympic
  Games. It gives years only for those, and says nothing of a notice, so
  their rows take dates and notice from the RSGB pages below.
- The RSGB page *Special temporary call signs for Royal Wedding* (updated
  12 April 2011, read as archived): `R` "from 29 April 2011 through to 9 May
  2011 inclusive only", as Ofcom had decided, with a notice of variation.
  Its examples include `GR0ABC`.
- The RSGB news item *Special callsigns for amateur radio stations during
  2012* (17 January 2012, read as archived): `Q` for the Diamond Jubilee,
  00:00 BST 5 May to 23:59 BST 10 June 2012, and `O` for the Olympic and
  Paralympic Games, 00:00 BST 21 July to 23:59 BST 9 September 2012, each
  with a notice of variation. The ARRL news item of 23 January 2012 gives
  the same dates.
- The RSGB news item *Get special Royal Wedding call sign letter* (4 May
  2018): `R`, valid only from 19 to 21 May 2018, with a notice of variation.
  The ARRL news item of 7 May 2018 gives the same. The RSGB's examples there
  have the shape of callsigns that may be held, so the row gives none.
- The RSGB news item *Homecoming Scotland 2014 NoV* (14 January 2014): `A`,
  25 January to 30 November 2014, with a notice of variation, for licensees
  whose main station address is in Scotland. It says Ofcom "will once again
  help", so there was an earlier use.
- That earlier use, in 2009, has no RSGB page read for it, and the one Ofcom
  paper that dates it (March 2016, below) gives only the year. 425 DX
  News (an Italian bulletin), magazine for August 2009: amateurs resident in
  Scotland may apply to use `A` "until 30 November", for Homecoming Scotland
  2009. It gives no start. The Horsham Amateur Radio Club's prefix list
  gives 10 August 2009 to 30 November for `2A`, and to 30 October for `GA`
  and `MA`; Club Log's page gives 25 January to 30 November for "2009/2014"
  together. The row gives only the end, and the page says who says what.

- Ofcom, *Policy on temporary call signs and call sign enhancement* (March
  2018), §5.3, read on 27 December 2026: `A` ("for 'Alba'") for Homecoming
  Scotland, for licensees with a main station address in Scotland, between
  Burns' Night and St Andrew's Day, example `MA6ABC`; and `O` "throughout
  2012" for all licensees in the UK and Crown Dependencies, example
  `2O0ABC`. It gives **no year** for `A`, so it is a source for both rows
  and settles the date of neither. Its "throughout 2012" does not match the
  dates the RSGB announced for `O`; the row gives the RSGB's, and the page
  says the two differ. §5.1 says use of a temporary RSL
  is authorised by varying the individual licence; that is the policy's
  general statement, so no row is marked `required` on its strength.
- Ofcom, *Amateur Radio Call Signs – Types, Variants and Embellishments*
  (March 2016), a paper for its forum with the RSGB, released on request and
  read from a downloaded copy on 1 January 2027: `A`, for "Alba", for
  stations with a main station address in Scotland, "to celebrate the
  Homecoming Scotland and the Robert Burns 250th anniversary in 2009 and
  again in 2014"; `V` for all, for the RSGB's centenary in 2013; and `O` for
  all, for the 2012 Games. It gives years only and mentions no notice for
  these, so the rows keep their dates and notices. It names no `Q`, `R`, or
  `K`, and calls its list "examples". The link is to the request's page,
  which has the paper among its attachments.
- Ofcom, *Amateur radio guidance* (updated 14 October 2025), §5.7.1, read on
  27 December 2026: `Q` "to mark the period of national mourning in 2022".
  That section names no other letter and does not mention a notice of
  variation (the document does elsewhere, for other things).
- The RSGB news item *Special Regional Secondary Locator Q* (16 September
  2022), read on 27 December 2026, dates that use: `Q` was available from
  14 September 2022 "until the end of official national mourning on Monday,
  19 September 2022", with a notice of variation, following requests from
  radio amateurs and contact from Ofcom. Its examples include `2Q0ABC`. The
  row takes its dates and notice from this item, so the RSGB is the body it
  names; "six days" is counted from the two dates. This is a separate use
  from June 2022, for the Platinum Jubilee.

- The Radiocommunications Agency page *Golden Jubilee Prefixes* (read as
  archived on 4 August 2002): `Q` from 1 to 30 June 2002, for all UK
  amateurs. Its use was optional, and the page mentions no notice.
- The RSGB news item *Special Centenary Prefixes GV, MV and 2V* (11 June
  2013): `V`, 5 to 31 July 2013, with a notice of variation, for any UK
  amateur. Essex Ham's item gives the example `MV6ABC`.
- The RSGB news items *Temporary RSL for Cornwall* (16 October 2015) and
  *K Regional Identifier for Cornwall* (27 November 2015): `K`, for Kernow,
  1 January to 31 December 2016, with a notice of variation, for licensees
  with a main station address in Cornwall, and only while the equipment was
  in Cornwall. The first says it was asked for after the recognition of the
  Cornish people under the Framework Convention on National Minorities.

Not recorded:

- The Ofcom page of 26 May 2022 says `Q` was used "in 2012 and again 2020"
  for earlier Jubilees. Nothing else read gives a use in 2020, so it has no
  row. There was one in 2002, for the Golden Jubilee; that "2020" is a slip
  for it is our guess, and the page does not say so.
- `E`, for the Silver Jubilee in 1977, and `T`, for the Isle of Man in 1979,
  were used for a time but are regional letters today. The build refuses a
  letter in both tables, and the lookup page has words only for a letter in
  one, so neither has a row.
- Accounts by individual operators, which name a person and their callsign.

The Coronation `R` row: the RSGB news item *Special RSL for Coronation celebrations*
(9 February 2023) gives the letter, the occasion, the two months, and that
it was optional; the RSGB page *Coronation call signs* adds that a Notice of
Variation was required and that the events finished on 30 June 2023. Both
were read on 26 December 2026. Neither says where in a callsign the letter
went or whether it took a regional letter's place, so the page does not
either. The table is known to be partial, and the page says so: a row is
added only once its source has been read. There may be letters and
occasions with no row. GR2HQ, held with a date in 2016, has none: the RSGB
news item *Support GR2HQ in IARU contest* (8 July 2016) describes it as the
UK's headquarters station in one contest, and names no wider use of `R`.

### `spreadsheet-cells.csv` — which callsign a damaged entry was

A spreadsheet can store `20APR` as a date, and a broken formula leaves an
error code such as `#REF!`. The files are kept as given to us, and this table
changes nothing read from them: the ledger, the databases, and the reports
still have the date. The callsign lookup uses it to count such a row for the
callsign it was, and so do the timeline and on-this-day pages, which share the
lookup's dates. What the file has keeps its own page there, marked as no
callsign and linked to the callsign.

One row per value per file: `entry` and `file` name the file, `as_read` is the
value in our normalised copy (a workbook shows only the day and month of a
date), and `callsign` is what it was. `basis` says how that is known, and a
test holds each row to it:

- `suffix-column`: the same row has a `suffix` column, which gives the letters.
- `same-row-elsewhere`: the open data named in `compared_with` lists the
  callsign with the same status, last changed on the same day.
- `place-in-order`: the list has no other column and is in order of callsign,
  and this callsign fits between the two that the date is between.
- `not-joined`: no callsign is named, and `reason` says why. The lookup page
  shows the reason.

It is a reviewed table and not a rule, because the day and month do not always
name the right callsign. `2020-02-20` in the October 2020 list of reserved
callsigns spells `20FEB`, but its row matches the one other files give for
`21FEB`. A damaged entry with no row here stops the build.

The text form, `20-Apr`, has no rows: removing the hyphen, as the lookup does
with every entry, already gives `20APR`. A row for each would hold up every
monthly file until about fifteen were typed in.

### `temporary-suffixes.csv` — suffixes that could be added for a time

Suffixes that could be added after a slash for a set period, such as
`/23C`. The lookup page uses the table when a callsign is typed with one:
it says what a named body records of the suffix and offers the callsign
without it. The suffix is recognised only by being in this table.

Columns and refusals are as for `temporary-letters.csv`, with two
differences: `suffix` is one to six capital letters or digits, without the
slash; and `reason` carries its own lead-in ("for the Coronation", "in
recognition of the NHS"), because not every source gives an occasion. There
is no `scope`, `example`, or `further`. The Anatomy page has a table of these
too, held to this file by the same test.

- `2K`: 425 DX News (an Italian bulletin) 449, of 11 December 1999, crediting
  the RSGB's magazine: "during January to celebrate the Millennium", for any
  callsign. The year is read from the bulletin's date.
- `YOTA`: the RSGB item of 1 August 2017, for clubs taking part in YOTA
  through local events, with their normal club callsign, 5 to 12 August. The
  year is read from the item's date.
- `2ZE`: the RSGB page on the suffix and its news item of 3 December 2021,
  1 to 26 December 2021. The page says it "does not require any individual
  authorisation from Ofcom", hence `not-required`.
- `70`: the RSGB news item of 27 May 2022 says a notice "is not necessary";
  its page on the suffix says it was only permitted during June.
- `23C`: the RSGB page *Coronation call signs* offers it during May and
  June 2023 to those not applying for a Notice of Variation, hence
  `not-required`.
- `NHS`: two uses, neither with a word on a notice. The Ofcom page named
  above lists it for 2020, "in recognition of the NHS" during the pandemic.
  The RSGB news item of 17 April 2020 announces it without giving a start;
  Club Log's page says it began that day, so the first row starts then. No
  end is given, because sources disagree: Club Log's page says
  9 July 2020, while the RSGB's campaign page, as archived on 14 July 2020
  and 4 February 2021, still invited its use. The RSGB news item of
  20 November 2020 gives the second use, 19 December 2020 to 9 January 2021.

### `prefix-formats.csv` — callsign prefix → station level

One row per prefix series as Ofcom issues them today. `issuing_status` is
`currently-issuing` or `formerly-issued`; `rsl_required` is true only for
the retained `2#0`/`2#1` Intermediate formats (`#` = the mandatory RSL
position). This table is the **current** system: community-sourced historical
issue-date *ranges* (per-block letter-by-letter chronologies) remain out of
scope for this directory.

The `introduced` column is a **narrow, regulator-anchored exception** to that
exclusion: a single introduction MONTH per recently-introduced series, recorded
only where a regulator primary fixes it — M8/M9 from Ofcom's October 2025
guidance, and M7 from the earliest M7 reservation (12 October 2018) in Ofcom's
own FOI-disclosed reservation data. It is not a community issue-date history; it
grounds the licence-chain-vs-callsign scope discipline (a callsign cannot have
been issued before its series existed — issues #915/#918). Contemporaneous
community notices (RSGB, Essex Ham) are cited only as corroboration, never as
the source.

Source: Ofcom, *Amateur radio guidance* (updated 14 October 2025), §5.2
Table 1; M8/M9 reservation detail: Ofcom, *Implementing Phase 2 and 3 of the
Amateur Review* (14 October 2025), <https://www.ofcom.org.uk/siteassets/resources/documents/manage-your-licence/amateur/amateur-radio-phase-2-and-3-review.pdf>;
M7 introduction anchor: Ofcom FOI-disclosed M7 reservation data (first
reservation 12 October 2018).

### `special-formats.csv` — special station callsign formats

Only the formats Ofcom's own documents state (Special Event Stations,
Special Contest Callsigns). Repeater/beacon/gateway conventions (GB3, GB7,
MB7) are community-documented and therefore excluded here pending a
primary citation.

Sources: Ofcom, *Implementing Phase 2 and 3 of the Amateur Review*
(14 October 2025), p. 2 (SES); Ofcom, *Amateur radio guidance* (updated
14 October 2025), §6.4 (SCC).

### `licence-category.csv` — product/class string → canonical category

Maps each raw `product` (open-data) / `licence_class` (FOI) string the
register uses to one canonical `normalised_category`. The same class is
written differently across source vintages — `Full` vs `Amateur Full Radio
Licence`, `Foundation` vs `Amateur Foundation Radio Licence` — so this table
collapses the vocabulary drift to a single category while the raw value is
still carried verbatim elsewhere (source fidelity). The value catalogue's
"Normalised licence category" section is generated from it, and flags any
non-blank product with no mapping rather than dropping it.

The two reciprocal categories are kept **distinct**: `Temporary Reciprocal`
is a short-term visitor authorisation (being phased out), whereas `Full
(Reciprocal)` is a permanent UK Full licence granted on a recognised foreign
qualification (HAREC / CEPT T/R 61-02) — different duration, rights and legal
basis. A blank product is not a category and is left as-is.

The special-event / Notice-of-Variation family is likewise kept in **three
distinct** categories rather than folded together: `Special Event Station`
(the event-bounded working — plain and the `NoV …` spellings), `Permanent
Special Event Station` (the open-ended `Perm …` / `NoV Permanent …`
spellings), and `Special Research Permit` (a research instrument, not an event
station). They differ in licence mechanics and temporal character — the
non-permanent stations are typically bounded by an event window, the permanent
variant and the research permit are open-ended — so they are held apart on the
same precedent as the reciprocal pair, with the raw spellings carried verbatim.
The value catalogue reports each category's attested reservation-window
coverage beside the table and flags the register's own counter-examples
(permanent records that nonetheless expire, event records left open) rather
than smoothing them.

Sources: Ofcom, *Amateur radio licence guidance for licensees* (2025); RSGB,
*Operating for Visitors* / *Operating Abroad* (CEPT T/R 61-01 vs 61-02).

### `forbidden-suffixes.csv` — suffixes Ofcom will not issue

The **ever-forbidden union**: **1,466** three-letter suffixes, one row each,
with a `first_known_forbidden` date column. This is the distinct union across
*every* forbidden-list disclosure the archive holds — the September 2016 FOI
sheet, the two August/September 2019 witnesses, and the December 2024 export —
each suffix carrying the earliest date at which it is known to have been
withheld. It replaces the earlier 2019-only list (a bare `suffix` column of
1,465 entries, which lacked `JIZ`).

The union basis is deliberate. A single point-in-time list is fragile: the
2024 export drops `QNF`/`ZFJ` (the working theory is that this is an artefact,
not a deliberate de-listing) and adds `JIZ`. Flagging against "ever forbidden"
is robust to that churn and to suspected omission errors — `QNF`/`ZFJ` stay in
the union, so a register row carrying them stays flagged. Treat presence here
as "was withheld at some point on the disclosures held", not as a statement of
current policy — Ofcom's current guidance describes withheld callsigns only
generally ("is not withheld (for example because it is offensive)", *Amateur
radio guidance*, §5.4.1 fn. 5).

`first_known_forbidden` is the earliest disclosure vintage or per-suffix
`LastModifiedDate` at which a suffix appears (ISO-ordered `yyyy-mm-dd` or
`yyyy-mm`). Most suffixes sit at the 2024 export's `2016-07-29` bulk origin;
`QNF`/`ZFJ`, absent from that export, are dated `2016-09` from the earliest
disclosure vintage; `JIZ` is `2020-12-10` from its own `LastModifiedDate`. It
is the per-suffix anchor for the `forbidden-suffix-issued-after-first-known-list`
flag (see `flags.md`).

**Provenance and curation**: this file is a curated reference input, but its
content is derived one-time from the held disclosures via
`src/ci/forbidden-suffix-history.ts` (which reads only the committed FOI
`forbidden-list` normalised files, never the `landing/` drop zone) so it cannot
silently drift from them. A test in
`src/sources/ofcom-amateur/components.test.ts` asserts this file's union and
first-known dates still match the disclosure-derived history; the standing
observation layer is `reports/forbidden-suffix-history.md`. Normalisation on
the underlying disclosures: UTF-8 BOM removed, CRLF→LF; within-disclosure
duplicate rows (2016's `ZIT`) are surfaced, never silently deduplicated.

### `forbidden-suffix-rationale.csv` — why a suffix is likely withheld (issue #196)

Categorises the rationale families behind a subset of the ever-forbidden
union, keyed by suffix: `category`, `epistemics` (`sourced` where Ofcom's
letter names it, `inferred` where the match is this project's), and `source`
(`ofcom-foi-337399`, or `itu-r-m1172` for what was matched). **699** of the
1,466 union suffixes are classified, across three families: 677 sourced and 22
inferred. The sourced ones rest on one primary source — Ofcom's
own FOI response (ref 337399, 2016-09-29, in
`archive/foi/wdtk-356636--all-callsigns-plus-forbidden/raw-extract-all-call-sign-list-nan-smith.md`),
which states the withholding rationale in its own words: an international
obligation (Radio Regulations Art 19.46 et seq) not to allow suffixes that
might be confused with internationally accepted signals — naming `SOS` as its
own worked example and the ITU Q-code series (linking ITU-R Recommendation
M.1172) as a further instance — plus an unwritten "conventional practice" of
withholding suffixes that might spell out generally offensive or
bullying-prone English words, which "does change over time, as taste and
social tolerance change".

- **`itu-q-code`** (676 suffixes) — the entire `QAA`–`QZZ` block (every
  combination, not merely the ones a Q-code table assigns a meaning to); the
  wholesale match corroborates Ofcom's own "programmed not to allow these as
  suffixes" wording as a blanket rule.
- **`itu-operational-abbreviation`** (22 suffixes) — a three-letter token
  ITU-R M.1172's Section II ("Miscellaneous Abbreviations and Signals")
  separately defines (`ADS`, `CFM`, `COL`, `DSC`, `ETA`, `KTS`, `MIN`, `MSG`,
  `MSI`, `NIL`, `PBL`, `PSE`, `RCC`, `REF`, `RPT`, `SAR`, `SIG`, `SLT`, `SVC`,
  `SYS`, `TFC`, `TXT`) — every one of which is independently on the
  forbidden-suffix union, a 100% hit rate against a 22-entry list that is not
  plausibly coincidence. Ofcom's letter does not name them, so these are the
  `inferred` ones.
- **`itu-signal-confusion`** (1 suffix, `SOS`) — the letter's own worked
  example of an internationally accepted signal.

**Deliberately absent**: the remaining 767 suffixes. Ofcom's letter confirms
its "conventional practice" bucket exists and describes its general
character, but publishes no per-suffix mapping, and this project has no
citable authority to attribute any specific three-letter string to it —
guessing which residual suffixes are "offensive" would be exactly the
invented rationale the project's epistemics rule forbids. Absence from this
file means "not attributable to a specific citable rule", never a claim about
any individual suffix; the section index's rationale breakdown quotes Ofcom's
words for the residual bucket collectively, not per suffix. Two further
suffixes worth naming for the record and NOT classified here: `TTT` (safety)
and `XXX` (urgency) are well known amateur/maritime procedural signals, but
ITU-R M.1172 — the only primary document held — does not define them, so they
are left unclassified rather than cited to a document that does not say so.

Generated by `src/ci/forbidden-suffix-rationale.ts` from the committed
`forbidden-suffixes.csv` union; `src/ci/forbidden-suffix-rationale.test.ts`
(`data-validity`) asserts the committed file still matches the generator's
output, so it cannot silently drift. Rendered per suffix (a "why is this
suffix withheld?" section on every per-suffix detail page) and as a
category breakdown quoting Ofcom's own wording (the section index's
`#rationale` anchor) by `src/ci/build-forbidden-section.ts`.

### `itu-call-sign-series.csv` — international call sign series (Appendix 42)

The full ITU table (952 series → allocated administration), extracted from
the xlsx export of the ITU GLAD application
(<https://www.itu.int/gladapp/Allocation/CallSigns>), fetched 2026-07-07.
© ITU. The UK holds 93 series: the complete `2AA–2ZZ`, `GAA–GZZ` and
`MAA–MZZ` blocks plus overseas-territory series (`VP/VQ/VS`, `ZB–ZJ`,
`ZN/ZO/ZQ`).

**Open question (to verify against a primary source)**: the series ranges
contain no digits, so how do `M7ABC` or `2E0ABC` fit `MAA–MZZ`/`2AA–2ZZ`?
The likely answer is that the series table allocates *prefixes* (the first
one or two characters — `M…` from `MAA–MZZ`; the two-character prefixes
`2A`–`2Z` from `2AA–2ZZ`), while callsign *formation* — prefix, then a
single digit, then the suffix letters — is defined separately in Article 19
of the ITU Radio Regulations. This reading needs verifying against the
Article 19 text before being stated as fact.

Empirical observations from the mirrored table that inform (but do not
settle) the question:

- **Series shapes**: of the 952 series, 652 are letter+letter (`GA…`), 208
  digit+letter (`2A…`, `3D…`), and 92 letter+digit (`H2A–H2Z` Cyprus,
  `A2A–A2Z` Botswana). **No digit+digit series exist** (nothing like `33A`)
  — the only excluded shape.
- **Allocation granularity reaches the third character**: split blocks exist
  — `3DA–3DM` Eswatini vs `3DN–3DZ` Fiji, and `SSA–SSM` Egypt vs `SSN–SSZ`
  Sudan — so a two-character prefix can be divided between administrations
  mid-range.
- **No `Q`-first series exist**: letter first-characters run A–Z excluding
  Q — the Q block is unallocated at the ITU level (Q codes), paralleling the
  community-cited rule against suffixes beginning with Q.
- A wrinkle sharpening the Article 19 to-do: Fiji's well-known amateur
  prefix is `3D2` — a *digit* in the third position, within its `3DN–3DZ`
  letter-range block — so the mapping from table ranges to transmitted
  prefixes involves formation rules the table alone does not express.

### `itu-entity-iso.csv` — ITU entity → ISO 3166-1 alpha-2 crosswalk

One row per distinct `allocated_to` entity in `itu-call-sign-series.csv`
(`allocated_to`, `iso_3166_alpha2`), so a resolved call-sign-series allocation
can render its administration's flag at the display edge. **Canonical-at-rest,
presentation-at-edge**: this table stores only the two plain ISO letters; the
flag emoji is composed from them at render time by the Unicode Regional
Indicator algorithm (`site/country-flag.js`), never stored.

It is a **separate, separately-sourced** bridge, not a rewrite of the ITU data:
the verbatim ITU entity string stays canonical and authoritative here as
elsewhere, and this file only pairs it with a code. The pairing is necessary
because ITU long-form names do not equal ISO short names by string equality
(`Argentine Republic` → `AR`, `Republic of Türkiye` → `TR`,
`Democratic People's Republic of Korea` → `KP`), and because rows that
concatenate a dependency onto its parent resolve to the **dependency's own**
territory (`… - Hong Kong` → `HK`, `Netherlands (Kingdom of the) - Aruba` →
`AW`, `New Zealand - Cook Islands` → `CK`).

Three entities hold a call-sign series but have **no national flag** — the
International Civil Aviation Organization, the United Nations, and the World
Meteorological Organization — and carry a **blank** code deliberately: they are
surfaced by name, never with a placeholder glyph.

Source: hand-curated by mapping each verbatim ITU entity to its ISO 3166-1
alpha-2 code, cross-checked against ISO 3166-1. ISO country codes are facts,
not a copyrightable table, and the flag itself is algorithmic (the Regional
Indicator composition of the two letters), so no third-party table is
reproduced. Completeness against `itu-call-sign-series.csv` and the tricky
reconciliations are held by
`src/v2/entity-iso-crosswalk.test.ts` (`data-validity`). See issue #201.

### `rsgb-special-contest-calls.csv` — RSGB Special Contest Calls

The full Special Contest Call (SCC) namespace enumeration extracted from the
RSGB Special Contest Calls page (<https://rsgbcc.org/hf/information/scc.shtml>).
One row per SCC code: `scc_code` (e.g. `G3ZME`'s contest call `G3Z`),
`base_callsign` (the licensee or club call the NoV is layered on, blank when the
code is unissued), `status` (the raw token as published), and `notes` (a
closed-vocabulary transparency column, empty for an ordinary row). SCCs are
RSGB-administered Notices of Variation on an Ofcom-issued base callsign, so this
table is genuinely independent of the Ofcom register (issue #693; surveyed on
\#109).

**Cite-don't-copy**: only the uncopyrightable three-column factual table is
extracted; the page's RSGB-authored prose (rules, FAQ, contest lists) is
copyrightable and is cited by URL + fetch date, never reproduced. The verbatim
page bytes are not committed. RSGB's typical terms are recorded in the publisher
register (`copyright-cite-only`).

**Carry-verbatim-and-flag**: the source is an Excel export pasted into the page
and carries artefacts that are surfaced, never silently corrected:
- status values are carried **exactly** as published — a lower-case `withdrawn`
  and a literal typo `Withdrawb` are both preserved and flagged in `notes`
  (`status-noncanonical-case` / `status-typo`), not rewritten. A closed status
  vocabulary (`Issued` / `Available` / `Withdrawn`) is enforced by a
  case-normalised comparison, with the two known anomalies allow-listed; a status
  outside that set stops the sweep loudly (a new class or a scrape error);
- hidden `x:str` cell attributes (leftover Excel content not rendered on the
  page, e.g. `x:str="Hoover GW3RDB "`) are attested source bytes, so they are
  **captured** into `notes` as `source-cell-remnant:<column>=<verbatim>` rather
  than discarded.

**Provenance and currency**: the sidecar `rsgb-special-contest-calls.meta.json`
records the source URL, the fetch timestamp, the page's own "Updated" banner
(text + parsed ISO date), and the row/status shape summary. The table is kept
current by a monthly scheduled sweep (`.github/workflows/scc-sweep.yml`) that
re-fetches, runs the sanity gate (row count within band, three columns, closed
status vocabulary, banner present and parseable — temp write then atomic rename),
and opens a review PR when the table changes. The parser
(`src/sources/rsgb-scc/parse-scc.ts`) is byte-deterministic and fixture-tested;
the committed table's invariants are held by
`src/sources/rsgb-scc/committed-table.test.ts` (`data-validity`).

**History**: the page dates the whole table and nothing in it, so when a code's
status changed can only be told by comparing copies. Two files keep what earlier
copies said, under the same cite-don't-copy treatment:
- `rsgb-special-contest-calls-history.csv` has every row of the first copy held,
  then for each later copy only the rows that differ from the copy before
  (`fetched`, `scc_code`, `base_callsign`, `status`, `held_by`). A row with
  neither a callsign nor a status says that copy no longer lists the code.
- `rsgb-special-contest-calls-history.meta.json` lists the copies: the day each
  was fetched, the day the table says it was updated, where it was fetched from,
  and its row count.

A copy is known by the day it was fetched, because the table is edited by hand
and can change without its date changing. The monthly sweep adds each changed
copy, and stops if the history does not end where the committed table stands.

The copies from before June 2026 were saved by the Internet Archive, and
`fetched` is the day it saved them. Each has the archive's address and digest,
so a page fetched from there again can be shown to be the one that was read.
A copy we fetched ourselves has `archived`, the address of a page the archive
saved with the same table, where one was found and agrees in every row. The site
offers each copy as a CSV file, with that page as its original.
`src/sources/rsgb-scc/backfill-history.ts` puts them in from pages saved by
hand; the pages themselves are not kept here, as they carry the publisher's
prose. Four things to know when reading them:
- **Until 2017 the table gave no status where a callsign was held.** In its
  place is the word "Individual" or the name of a club or group, which is in
  `held_by` as spelt, so one club can appear under more than one spelling. The
  status is blank and not `Issued`, which those tables do not say.
- **The copy of 16 January 2013 lists only the callsigns that were held**, and
  gives no date. Its `updated` is the day the archive saved it, and it is marked
  `heldOnly`: a callsign missing from it is not known to have been available or
  withdrawn. It has some callsigns with a regional letter in brackets, such as
  `G0B (M)`, which is not kept, so its two rows for `G7V` are one here.
- **Statuses are as spelt**, `Availablel` and `Withdrawn until 01.01.2016l`
  among them.
- **There are gaps.** The longest is from 28 July 2017 to 18 February 2021. A
  change first seen after a gap may have been made at any time in it, and one
  made and undone within it is not seen at all. The list saved in January 2013
  may already have been out of date, so a change first seen after it may have
  been made before that day.

The callsign page draws a contest callsign's dates from these files, and says
that they are the dates of tables, not of issue.

### `callsign-format.md` — permitted call-sign characters (ITU Article 19)

Not tabular data but a reference note: what characters a call sign may
contain per ITU Radio Regulations **Article 19 §III** — the letters A–Z and
the digits, **accented letters explicitly excluded**, and nothing confusable
with a distress signal. It records how that grounds the parser's plain
alphabet (`A–Z`/`0–9` plus the notation characters `/` and `#`) and the
browsers' legible-call-sign flagging, and the crucial caveat that policy is
not the data — the mirror surfaces whatever is actually in a register value,
flagging (never assuming away) anything outside the permitted set. This also
supplies the Article 19 primary source the `itu-call-sign-series.csv` open
question above asks for on the *alphabet* (the fuller series-to-formation
mapping still merits its own verification). Source cited in the file.

### `publishers.json` — the publisher register (#618)

One hand-curated entry per body that originates, archives, aggregates or hosts
the material the mirror holds — Ofcom, the UK Government Web Archive, The
National Archives, the Internet Archive, WhatDoTheyKnow, the ITU, RSGB, the
OARC wiki, Wikipedia, GitHub, and the mirror itself (`self`). Each entry
carries: `id` (a stable slug referenced elsewhere), `name`, `roles`
(multi-valued: `originator` / `official-archive` / `web-archive` /
`foi-aggregator` / `community-documentation` / `incidental-host`), optional
`operator`, `url`, `channels` (the witness `channel` tokens that resolve to
this publisher), `licenceBasis` (a closed token — the publisher's
default/typical basis, which a specific publication may override),
`licenceStatement` with a cited `licenceUrl`, `authorityCeiling` (the ADR 0014
rung material witnessed only via this publisher may at most carry), optional
`fetchConstraints`, and `notes`.

It is JSON, not CSV, because `roles` and `channels` are multi-valued and
`licenceStatement` is multi-sentence prose. It is the **vocabulary** every
witness `channel` resolves through: `src/ci/validate-publishers.ts` (run inside
`validate:data`) enforces unique ids, one publisher per channel token, the
closed role/licence/ceiling vocabularies, well-formed URLs, and that every
witness channel recorded across both archive lanes resolves to an entry — so
an unknown channel fails loudly rather than rendering as a raw token. The
typed reader is `src/shared/publishers.ts`.

The `authorityCeiling` reuses ADR 0014's source-authority rungs verbatim
(`Official` / `FOI` / `Reference` / `Community` / `Self`) — it is a
cross-check ceiling, never a persisted trust rung. Ceiling assignments for
archive replays (e.g. whether a proven-byte-identical Internet Archive replay
of an official publication sits at the official rung) are subject to the
queued maintainer decision on #618; the Internet Archive's ceiling is recorded
provisionally at `Reference` pending it.

## Conventions

- CSV, UTF-8, LF, header row, minimal quoting — matching the repository's
  derivative conventions so tooling is uniform.
- `notes` columns carry row-specific facts only; general context lives in
  this README.
- Consumers must treat unknown values leniently (e.g. an RSL letter absent
  from `rsl.csv` is "unknown", which is itself a reportable signal — see the
  temporary/special RSLs such as the 2022 `Q`, which are deliberately not
  enumerated here).

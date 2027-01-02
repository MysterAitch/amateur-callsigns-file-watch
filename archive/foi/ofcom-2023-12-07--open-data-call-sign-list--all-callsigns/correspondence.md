# FOI publication record — amateur callsign list (Ofcom disclosure log, "Call Sign List for Open Data 07-12-23")

| | |
|---|---|
| **Ofcom reference** | 01731777, from Ofcom's letter of 13 December 2023 (`letterUrl` in `meta.json`); the CSV states none |
| **Publication channel** | a CSV served directly from Ofcom's website, under its FOI responses for December 2023; the same bytes are mirrored on the UK Government Web Archive (UKGWA) |
| **Data vintage** | **2023-12-07** — the filename's `07-12-23` and the latest `Last Modified Date` in the data (2023-12-07) agree |
| **Requester** | not named in the letter |

## Overview

- **What this entry is**: a full amateur-callsign register export in the same
  Salesforce-era shape as the 24 November 2023 list
  ([`ofcom-2023-11-24`](../ofcom-2023-11-24--call-sign-list--all-callsigns/)),
  made thirteen days later to answer another request. Header shape
  `Value,Status,Product,Type,Call Sign MMSI: Last Modified Date`.
- **Contents**: 108,992 records — 99,581 `Allocated`, 9,169 `Reserved`,
  233 `Available`, 9 blank statuses. `Product` carries the licence-product
  vocabulary verbatim; `Type` is `Call Sign - Amateur` throughout. The
  last-modified dates span 2016-07-23 to 2023-12-07.
- **Relationship to the 24 November list**: 70 more records than the 24 November
  snapshot, consistent with a fortnight of ordinary register churn.
- **Anomalies, recorded not repaired**:
  - **No Excel-mangled callsigns** — unlike the 24 November list (which carries
    13), this export is free of the `20APR → 20-Apr` date-mangling artefact,
    despite the identical header shape. A genuine divergence between the two
    export runs, recorded not smoothed over.
  - `G6 FMU` carries an interior space; `g0jrk` is lower-case. Preserved
    verbatim.
  - 9 rows assert a callsign with a blank status — data, never backfilled.
- **Provenance witnesses agree**: the live Ofcom copy and the UKGWA mirror are
  **byte-identical** (sha256 `855875…`). The live copy is ingested as the primary
  raw; the UKGWA mirror is the corroborating witness.

## Exchange

Ofcom received the request on 6 December 2023 and answered on 13 December. Its
letter says the request was for a list of all UK amateur radio callsigns
previously allocated, as of December 2023, with the type of licence, the status,
and where possible the date of allocation, and that the list attached is as of
7 December 2023. The letter is linked from `meta.json` and not held here.

This entry first called the list an open-data publication with no request
behind it, from the name of the file. The letter shows that was wrong.

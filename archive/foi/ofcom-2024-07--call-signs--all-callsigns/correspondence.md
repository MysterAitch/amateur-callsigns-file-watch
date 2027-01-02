# FOI publication record — amateur callsigns register (Ofcom disclosure log, July 2024)

| | |
|---|---|
| **Ofcom reference** | 01841245, stated in Ofcom's letter (`letterUrl` in `meta.json`); the CSV itself carries none |
| **Publication channel** | Ofcom FOI disclosure log, filed under July 2024 (`.../about-ofcom/foi/2024/july/call-signs.csv`) |
| **Response date** | 3 July 2024, the date of the letter |
| **Requester** | not known (a disclosure-log publication is not attributed) |
| **Data vintage** | **2024-06-14** — stated in the letter (see below) |

## Overview

- **What this entry is**: a full amateur-callsign register export served as a
  CSV on Ofcom's FOI disclosure log — every callsign with its licence product,
  status and a record last-modified date. It is the machine-readable register
  as of 14 June 2024, one of a family of near-identical disclosure-log
  register CSVs spanning 2024–2025.
- **Header shape** (`Call sign,Product,Status,Type,Call Sign MMSI: Last Modified
  Date`): the callsign column is spelled `Call sign` (with a space); `Product`
  is the licence class; `Type` is the constant service discriminator; the final
  column is a record last-modified timestamp. No byte-order mark.
- **Contents**: 155,346 records — 102,936 `Allocated`, 51,955 `Reserved`,
  444 `Available` and 11 blank statuses (preserved as data). Products:
  58,987 Full, 35,336 Foundation, 14,051 Intermediate, 1,881 Club, 90 Temporary
  Reciprocal, and 45,001 blank (Product is undisclosed for most Reserved and
  Available callsigns). `Type` is `Call Sign - Amateur` on every row.
- **Dates**: last-modified values run 2016-07-23 (a bulk migration floor shared
  across the family) to 2024-06-14; day-first ordering is proven by 61,880
  day>12 values, none month>12.
- **Anomalies, recorded not repaired**: two callsigns are Excel date-mangled at
  source — `21-Feb` (Reserved) and `21-Oct` (Allocated) — carried verbatim, never
  reconstructed to a guessed suffix; `g0jrk` and `2e1GTD` are lower-case;
  `G6 FMU` carries an interior space; and the register holds 465 four-character,
  39 six-, 34 seven- and 45 eight-character callsigns (heritage two-letter and
  reciprocal `M/…` forms). All preserved as data, never cleaned.
- **Vintage**: Ofcom's letter describes the list as "as of 14 June 2024", the
  date the report was generated, and the newest last-modified date in the file
  is the same day. The entry was first dated July 2024, the month the disclosure
  log files it under, before the letter had been read. Its key keeps that month.
- **Provenance witnesses**: only the live Ofcom disclosure-log copy is held
  (sha256 `232335fe…`). No UK Government Web Archive capture of these exact bytes
  appears in the harvest manifest (contrast `ofcom-01420046`, corroborated by a
  UKGWA mirror).

## Exchange

Ofcom's letter of 3 July 2024 is on its website (`letterUrl` in `meta.json`) and
is not copied here. No other correspondence is held.

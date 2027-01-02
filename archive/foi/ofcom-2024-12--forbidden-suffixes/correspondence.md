# FOI publication record — forbidden amateur radio callsigns (December 2024)

| | |
|---|---|
| **Ofcom reference** | 01919044, stated in Ofcom's letter (`letterUrl` in `meta.json`) |
| **Publication channel** | Ofcom FOI disclosure log (`www.ofcom.org.uk/siteassets/resources/documents/about-ofcom/foi/2024/december/forbidden-amateur-radio-callsigns.csv`) |
| **Requested** | 2024-11-08 (the day Ofcom received it) |
| **Responded** | 2024-12-05 |
| **Outcome** | successful (a forbidden-suffix list was published in full) |
| **Requester** | not named on the disclosure log |
| **Data vintage** | **2024-12** (disclosure-log publication month); the list's own `LastModifiedDate` values top out at 2020-12-10, so the data's currency predates publication (see below) |

## Overview

- **Provided**: `forbidden-amateur-radio-callsigns.csv` — the list of
  three-letter suffixes withheld from issue, as **two columns, `Name` and
  `LastModifiedDate`** (1,464 suffix rows). The two-column shape and the
  `LastModifiedDate` attribute are consistent with a **Salesforce object
  export** (declared, not verified) — the same platform Ofcom names as its
  licensing database in the 2017 response (`ofcom-2017-07-03`).
- **Per-suffix provenance** — the feature the earlier forbidden lists lack:
  every row carries a last-modified timestamp. The distribution is **not
  uniform**: 1,463 rows share `29/07/2016 17:19` (the list's apparent origin
  bulk) and a single row — `JIZ` — carries `10/12/2020 09:10`, i.e. one
  suffix modified more than four years after the rest. Showing that shape (a
  one-outlier histogram) is the point; it is not reducible to a single date.
- **Change since 2019** — this is the first forbidden disclosure to differ
  from the 2016/2019 set. Against the 2019 lists (`ofcom-756622`,
  `wdtk-596532`; both the same 1,465-suffix set as 2016) the 2024 list is
  **`+JIZ`, `−QNF`, `−ZFJ`** (1,465 − 2 + 1 = 1,464). `QNF` and `ZFJ` were
  on the list in 2016 and 2019 and are gone by 2024; `JIZ` is new. The
  drivers are not stated in the disclosure — a genuine policy change, an
  export artefact, or both, are all live possibilities (declared, not
  verified).
- **Paired document**: a same-titled PDF
  (`…/pdf_file/0033/196674/forbidden-amateur-radio-callsigns.pdf`) was
  web-archived by the UK Government Web Archive on 2023-01-03 — evidence a
  forbidden-suffix document under this title existed on the disclosure log
  well before the December 2024 CSV listing (declared, not verified as the
  same list; not committed here — the CSV is the machine-readable disclosure).
- **Sent with it**: the same letter came with a list of M7 Foundation callsigns,
  which is [`ofcom-01919044`](../ofcom-01919044--m7-foundation-callsigns/).

## Exchange

Ofcom's letter is on its website and is not copied here. No other correspondence
is held.

# FOI publication record — response 1-307858793 (amateur callbook, October 2015)

| | |
|---|---|
| **Ofcom reference** | 1-307858793 |
| **Publication channel** | Ofcom's FOI-responses pages, October 2015 (`stakeholders.ofcom.org.uk/freedom-of-information/foi-responses/2015/October2015/1-307858793/`) |
| **Recovered from** | UK Government Web Archive, captures of 2016-07-07 |
| **Requested** | not stated |
| **Responded** | 2015-10-22, the day Ofcom's page says the request was closed. The letter is undated |
| **Outcome** | successful |
| **Requester** | not named in what Ofcom published |
| **Data vintage** | 2015-10-21, from the workbook's name; it was last saved that day |

## Overview

- **Asked**: for "an amateur call sign database", in the letter's words.
- **Provided**: "the list requested", a workbook that Ofcom named Amateur
  Callbook Data. The letter says nothing else of what the list covers.
- **The workbook is not kept here.** Each row has room for a licence holder's
  name and home address beside the callsign, and 61,549 rows have them. This
  archive takes the callsigns and nothing else. The workbook's size and checksum
  are in this entry's `meta.json`, and it can be had from Ofcom's own page, as
  the UK Government Web Archive keeps it.
- **What was taken**: the two columns `Prefix` and `Call-Sign Characters`,
  written together, for all 83,190 rows. They are put in order of callsign, and
  are otherwise as they were: regional letters, four callsigns begun in small
  letters, and repeats are kept. `src/shared/callsigns-only-extract.ts` makes the
  same file again from the same workbook.
- **Details Ofcom withheld**: the other 21,641 rows have "Details witheld at
  Licensee's request by Ofcom" (its spelling) in place of a name and address,
  and `N` in a column headed `Call-Book Publish`. That column is left out here
  too. Their callsigns are in what Ofcom published, and so are in this list.
- **Club names, also left out**: 1,160 of the 61,549 rows have a club's name in
  the column `Club Name`, each with a person's name and address beside it. They
  are 1,158 callsigns, regional letters left out, and the name is of the club
  that holds the callsign, not of one its holder belongs to: 1,153 of them have
  a club licence in the list of September 2016
  ([`wdtk-356636`](../wdtk-356636--all-callsigns-plus-forbidden/)). 87 names are
  on more than one callsign, 184 in all, every one of them a club licence there.
  In the 21,641 rows above, that column has the words on details withheld, so
  how many of those are clubs cannot be told from it.
- **The callsigns**: 83,112 as they are written, or 83,099 once a regional
  letter is left out. 77 are on more than one row.
- **Against the full list of September 2016**
  ([`ofcom-2016-09-20`](../ofcom-2016-09-20--callsign-database--all-callsigns/)),
  the earliest full list held: of the 83,099, 81,010 are Allocated there, 2,088
  are Reserved, and one is not listed. Of the callsigns it has as Allocated,
  3,668 are not in the callbook. The workbook gives no status, and none is given
  for it here.
- **Against the lists of available callsigns**: 15 of the callbook's callsigns
  are in the list of January 2016
  ([`wdtk-309076`](../wdtk-309076--available-callsigns-list/)).
- **One row is odd**: its prefix and its characters each begin with a 9, and
  together they are not a callsign. It is kept as it was.
- **Significance**: it is eleven months older than the earliest full list held.
  It shows which callsigns were in Ofcom's callbook data then, where the lists
  of available callsigns from the same time show which were free. Ofcom does not
  say whether every licence holder's callsign is in it.

## Exchange

The exchange is the single published letter (see the raw extract). No
requester-side thread is known.

#!/usr/bin/env node

/**
 * One-shot: derives again, from their raw bytes, the four entries of the frozen
 * baseline that were derived from text read in the wrong encoding.
 *
 * Why this was allowed, and why it is not a way to change the baseline, is in
 * ADR 0021 (the addendum on the four misread entries). It uses the converter
 * that made the files first, and not the ledger, so that the baseline stays a
 * second derivation for the ledger's to be compared with.
 *
 * It writes only where the committed files are exactly what the old reading
 * gives, so nothing but the encoding can change. Running it twice does nothing
 * the second time.
 */

import * as fs from 'fs';
import * as path from 'path';
import { DIRS } from '../../shared/constants.ts';
import { parseSourceFileName } from '../../shared/archive.ts';
import { parseJsonObject } from '../../shared/json-shape.ts';
import { decodeSourceText } from '../../shared/source-text.ts';
import { renderStatsJson } from '../../shared/stats.ts';
import { calculateContentHash, serialiseJson, type ArchiveMeta } from '../../shared/utils.ts';
import { convertRawCsv } from './normalise.ts';

const MISREAD_ENTRIES: readonly string[] = ['2022-05-30', '2023-02-20', '2025-04-08', '2025-06-04'];

function derivedFiles(text: string, key: string, meta: ArchiveMeta): Map<string, string> {
  const referenceDateIso = meta.ofcomReportedUpdateIso ?? meta.fetchedAt?.slice(0, 10) ?? key;
  const result = convertRawCsv(text, { referenceDateIso }, meta.ignoredLines ?? [], meta.converter?.variant);
  return new Map([
    ['normalised.csv', result.csv],
    ['components.csv', result.componentsCsv],
    ['stats.json', renderStatsJson(result.stats)],
  ]);
}

export function rederiveEntry(archiveDir: string, key: string): 'derived again' | 'already right' {
  if (!MISREAD_ENTRIES.includes(key)) throw new Error(`${key} is not one of the misread entries: ${MISREAD_ENTRIES.join(', ')}`);
  const dir = path.join(archiveDir, key);
  const metaPath = path.join(dir, 'meta.json');
  const meta = parseJsonObject(fs.readFileSync(metaPath, 'utf8'), metaPath) as ArchiveMeta;
  const sourcePath = path.join(dir, parseSourceFileName(meta));
  const bytes = fs.readFileSync(sourcePath);

  const right = derivedFiles(decodeSourceText(bytes, sourcePath), key, meta);
  const committed = new Map([...right.keys()].map(name => [name, fs.readFileSync(path.join(dir, name), 'utf8')]));
  if ([...right].every(([name, text]) => committed.get(name) === text)) return 'already right';

  const asMisread = derivedFiles(bytes.toString('utf8'), key, meta);
  const unexplained = [...asMisread].filter(([name, text]) => committed.get(name) !== text).map(([name]) => name);
  if (unexplained.length > 0) {
    throw new Error(`${key}: ${unexplained.join(', ')} differ from what the old reading gives, so the encoding does not explain them. Nothing was written.`);
  }

  for (const [name, text] of right) {
    const recorded = meta.files[name];
    if (recorded === undefined) throw new Error(`${key}: meta.json does not record ${name}. Nothing was written.`);
    recorded.bytes = Buffer.byteLength(text);
    recorded.sha256 = calculateContentHash(text);
  }
  for (const [name, text] of right) fs.writeFileSync(path.join(dir, name), text);
  fs.writeFileSync(metaPath, serialiseJson(meta));
  return 'derived again';
}

if (import.meta.main) {
  for (const key of MISREAD_ENTRIES) console.log(`${key}: ${rederiveEntry(DIRS.archive, key)}`);
}

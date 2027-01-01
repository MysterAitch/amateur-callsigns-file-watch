import * as zlib from 'node:zlib';

// Workbooks for tests, built by hand: a stored (uncompressed) zip container
// with the few parts the reader in src/shared/xlsx-extract.ts looks at.

export function storedZip(files: Record<string, string>): Buffer {
  const chunks: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const nameBytes = Buffer.from(name, 'utf8');
    const data = Buffer.from(content, 'utf8');
    const crc = zlib.crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    chunks.push(local, nameBytes, data);

    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0);
    dir.writeUInt32LE(crc, 16);
    dir.writeUInt32LE(data.length, 20);
    dir.writeUInt32LE(data.length, 24);
    dir.writeUInt16LE(nameBytes.length, 28);
    dir.writeUInt32LE(offset, 42);
    central.push(dir, nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const centralBytes = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(Object.keys(files).length, 8);
  eocd.writeUInt16LE(Object.keys(files).length, 10);
  eocd.writeUInt32LE(centralBytes.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, centralBytes, eocd]);
}

export interface FixtureSheet {
  name: string;
  cells: string;
}

// Assembles a workbook with the given sheets, optional shared strings and
// one custom number format (id 164) applied by style index 1.
export function workbookOf(sheets: FixtureSheet[], options: { sharedStrings?: string[]; customFormat?: string; date1904?: boolean } = {}): Buffer {
  const files: Record<string, string> = {
    'xl/workbook.xml':
      `<workbook>${options.date1904 === true ? '<workbookPr date1904="1"/>' : ''}<sheets>` +
      sheets.map((s, i) => `<sheet name="${s.name}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') +
      '</sheets></workbook>',
    'xl/_rels/workbook.xml.rels':
      '<Relationships>' +
      sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') +
      '</Relationships>',
    'xl/styles.xml':
      '<styleSheet>' +
      (options.customFormat === undefined ? '' : `<numFmts count="1"><numFmt numFmtId="164" formatCode="${options.customFormat}"/></numFmts>`) +
      '<cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="164"/></cellXfs>' +
      '</styleSheet>',
  };
  if (options.sharedStrings !== undefined) {
    files['xl/sharedStrings.xml'] =
      '<sst>' + options.sharedStrings.map(s => `<si><t>${s}</t></si>`).join('') + '</sst>';
  }
  sheets.forEach((sheet, i) => {
    files[`xl/worksheets/sheet${i + 1}.xml`] = `<worksheet><sheetData>${sheet.cells}</sheetData></worksheet>`;
  });
  return storedZip(files);
}

/** The cells of a sheet of plain text, a row at a time. */
export function textCells(rows: readonly (readonly string[])[]): string {
  return rows.map((row, r) => `<row r="${r + 1}">${row.map((text, c) => `<c r="${String.fromCharCode(65 + c)}${r + 1}" t="inlineStr"><is><t>${text}</t></is></c>`).join('')}</row>`).join('');
}

// A lint rule: source files hold no raw character a reader cannot see or
// cannot tell from an ordinary one. Such a character is written as its escape.
//
// It exists because a placeholder was once typed as raw NUL bytes. Nothing
// showed it in review, git treated the file as binary, and an editor refused
// to open it, which blocked an unrelated safety fix. A sweep then found raw
// control bytes in more files, and no-break spaces, zero-width characters, and
// direction overrides in others.
//
// The rule reads the file's text, not its syntax tree, so it covers code,
// strings, templates, regular expressions, and comments alike, and an escape
// (backslash, u, four digits) passes because it is six visible characters.
//
// Bound, stated so the rule is not believed wider than it is: it runs only on
// the files the lint run covers. It does not judge visible typography (curly
// quotes, dashes, arrows), nor any variation selector (the ones that follow
// some emoji, the Mongolian ones, and the ideographic ones).
//
// A byte order mark that opens the file is reported apart from the rest:
// ESLint removes it from the text a rule reads, and that is the position an
// editor's "UTF-8 with BOM" setting puts one in.

import type { Rule } from 'eslint';

interface Range {
  readonly from: number;
  readonly to: number;
  readonly what: string;
}

// Code points, not glyphs: this file must pass its own rule.
const UNSEEN: readonly Range[] = [
  { from: 0x0000, to: 0x0008, what: 'control character' },
  { from: 0x000b, to: 0x000c, what: 'control character' },
  { from: 0x000e, to: 0x001f, what: 'control character' },
  { from: 0x007f, to: 0x009f, what: 'control character' },
  { from: 0x00a0, to: 0x00a0, what: 'no-break space' },
  { from: 0x00ad, to: 0x00ad, what: 'soft hyphen' },
  { from: 0x034f, to: 0x034f, what: 'invisible joiner' },
  { from: 0x061c, to: 0x061c, what: 'direction mark' },
  { from: 0x115f, to: 0x1160, what: 'invisible filler' },
  { from: 0x1680, to: 0x1680, what: 'unusual space' },
  { from: 0x17b4, to: 0x17b5, what: 'invisible vowel' },
  { from: 0x180e, to: 0x180e, what: 'invisible separator' },
  { from: 0x2000, to: 0x200a, what: 'unusual space' },
  { from: 0x200b, to: 0x200d, what: 'zero-width character' },
  { from: 0x200e, to: 0x200f, what: 'direction mark' },
  { from: 0x2028, to: 0x2029, what: 'line or paragraph separator' },
  { from: 0x202a, to: 0x202e, what: 'direction override' },
  { from: 0x202f, to: 0x202f, what: 'unusual space' },
  { from: 0x205f, to: 0x205f, what: 'unusual space' },
  { from: 0x2060, to: 0x2065, what: 'zero-width character' },
  { from: 0x2066, to: 0x206f, what: 'direction override' },
  { from: 0x2800, to: 0x2800, what: 'blank pattern' },
  { from: 0x3000, to: 0x3000, what: 'unusual space' },
  { from: 0x3164, to: 0x3164, what: 'invisible filler' },
  { from: 0xe000, to: 0xf8ff, what: 'private-use character' },
  { from: 0xfdd0, to: 0xfdef, what: 'noncharacter' },
  { from: 0xfeff, to: 0xfeff, what: 'byte order mark' },
  { from: 0xffa0, to: 0xffa0, what: 'invisible filler' },
  { from: 0xfff0, to: 0xfffc, what: 'unassigned or annotation character' },
  { from: 0xfffd, to: 0xfffd, what: 'replacement character, the mark of a failed decode' },
  { from: 0x13430, to: 0x1343f, what: 'invisible format control' },
  { from: 0x1bca0, to: 0x1bca3, what: 'invisible format control' },
  { from: 0x1d173, to: 0x1d17a, what: 'invisible format control' },
  { from: 0xe0000, to: 0xe007f, what: 'invisible tag character' },
  { from: 0xf0000, to: 0xffffd, what: 'private-use character' },
  { from: 0x100000, to: 0x10fffd, what: 'private-use character' },
];

/** What kind of unseen character a code point is, or undefined when it is an ordinary one. */
export function unseenKind(codePoint: number): string | undefined {
  // Fast path: tab, line feed, carriage return, and printable ASCII.
  if (codePoint === 0x09 || codePoint === 0x0a || codePoint === 0x0d) return undefined;
  if (codePoint >= 0x20 && codePoint <= 0x7e) return undefined;
  // The last two code points of every plane, the basic one included.
  if ((codePoint & 0xfffe) === 0xfffe) return 'noncharacter';
  return UNSEEN.find((range) => codePoint >= range.from && codePoint <= range.to)?.what;
}

/** `U+0000` form, for naming a character that cannot be shown. */
export function codePointLabel(codePoint: number): string {
  return `U+${codePoint.toString(16).toUpperCase().padStart(4, '0')}`;
}

/** The escape to write in its place in a string, template, or regular expression. */
export function escapeFor(codePoint: number): string {
  const hex = codePoint.toString(16).toUpperCase();
  return codePoint <= 0xffff ? `\\u${hex.padStart(4, '0')}` : `\\u{${hex}}`;
}

export const noUnseenCharacters: Rule.RuleModule = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow raw characters that cannot be seen or told apart; write the escape instead.',
    },
    schema: [],
    messages: {
      unseen:
        'Raw {{label}} ({{what}}) in source. It cannot be seen or told apart in review. In a string, template, or regular expression write {{escape}}; in a comment, name it in words.',
      leadingMark:
        'The file starts with a raw U+FEFF (byte order mark). It cannot be seen in review. Save the file as UTF-8 without one.',
    },
  },
  create(context) {
    return {
      Program() {
        const sourceCode = context.sourceCode;
        const text = sourceCode.text;
        if (sourceCode.hasBOM) {
          context.report({ loc: { line: 1, column: 0 }, messageId: 'leadingMark' });
        }
        let index = 0;
        for (const character of text) {
          const codePoint = character.codePointAt(0);
          if (codePoint !== undefined) {
            const what = unseenKind(codePoint);
            if (what !== undefined) {
              context.report({
                loc: {
                  start: sourceCode.getLocFromIndex(index),
                  end: sourceCode.getLocFromIndex(index + character.length),
                },
                messageId: 'unseen',
                data: { label: codePointLabel(codePoint), what, escape: escapeFor(codePoint) },
              });
            }
          }
          index += character.length;
        }
      },
    };
  },
};

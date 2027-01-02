// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { JSDOM } from 'jsdom';
import { defaultHomeModel, enhanceHomeModel, parseHoldings, renderHomeSections, HOME_SECTION_ORDER, HOME_SECTION_REGISTRY } from './home-sections.js';
import { passesSchemeAllowlist } from './safe-url.js';
import { LINK_TARGET_CORPUS, MARKUP_SPELT_CORPUS } from '../../src/testing/link-target-corpus.ts';
import { assertNonEmpty } from '../../src/testing/non-vacuity.ts';

// Every place the v1 surface gives the browser somewhere to go (issue #1204).
//
// el() guards a link target it is handed, but an element it returns is an
// ordinary DOM node: `node.setAttribute('href', value)` afterwards reaches the
// page without passing any guard, and that is how the home page's link helper
// came to set its targets. Reading found it twice and nothing failed, because
// no test asked where targets are assigned. This one does, in two ways: the
// modules' source is swept for every form an assignment can take and held to
// an inventory, and the home page is rendered from hostile inputs to show what
// can and cannot reach a link target.
// Test names follow Subject_Scenario_Outcome.

const V1 = path.join('site', 'v1');

// Attributes whose value the browser navigates to, fetches, or submits to.
const NAVIGABLE_ATTRIBUTES = ['href', 'src', 'action', 'formaction', 'cite', 'data', 'poster', 'srcset', 'srcdoc', 'ping', 'background', 'manifest', 'xlink:href'];

function v1Modules(): string[] {
  return assertNonEmpty(fs.readdirSync(V1).filter(name => name.endsWith('.js')).sort(), 'v1 modules');
}

// A module's code lines, numbered, with comment-only lines dropped so that
// prose about an API is not mistaken for a call to it.
function codeLines(name: string): { line: number; text: string }[] {
  return fs.readFileSync(path.join(V1, name), 'utf8').split(/\r?\n/)
    .map((text, index) => ({ line: index + 1, text }))
    .filter(({ text }) => !/^\s*(?:\/\/|\/?\*)/.test(text));
}

const SET_ATTRIBUTE = /\.setAttribute(?:NS)?\(\s*([^,]+?)\s*,\s*(.+)\)\s*;?\s*$/;
const STRING_LITERAL = /^'[^'$]*'$/;

// How a setAttribute call treats a navigable attribute: its value is written
// in the source, passes through the guard on the way in, or neither.
function attributeAssignments(): string[] {
  const found: string[] = [];
  for (const name of v1Modules()) {
    const lines = codeLines(name);
    // A name held in a module constant is still a name written in the source.
    const constants = new Map(lines.flatMap(({ text }) => {
      const declared = /^const ([A-Z][A-Z0-9_]*) = ('[^'$]*');$/.exec(text);
      return declared === null ? [] : [[declared[1] ?? '', declared[2] ?? ''] as const];
    }));
    for (const { text } of lines) {
      const match = SET_ATTRIBUTE.exec(text);
      if (match === null) continue;
      const written = match[1] ?? '';
      const attribute = constants.get(written) ?? written;
      const value = match[2] ?? '';
      if (!STRING_LITERAL.test(attribute)) {
        found.push(`${name}: an attribute whose name is not written in the source`);
        continue;
      }
      const attributeName = attribute.slice(1, -1).toLowerCase();
      if (!NAVIGABLE_ATTRIBUTES.includes(attributeName)) continue;
      const how = STRING_LITERAL.test(value) ? `fixed text ${value}`
        : /^neutraliseDisallowedScheme\(.+\)$/.test(value) ? 'through the guard'
          : 'UNGUARDED';
      found.push(`${name}: ${attributeName} - ${how}`);
    }
  }
  return found;
}

// Assignments to a navigable DOM property, and calls that move the page or its
// address, none of which touch an attribute.
const PROPERTY_OR_NAVIGATION = /\.(?:href|src|action|formAction|cite|data|poster|srcset|srcdoc|innerHTML|outerHTML)\s*=(?!=)|\blocation\s*=(?!=)|\blocation\.(?:assign|replace)\(|\bwindow\.open\(|\.navigate\(|\.(?:pushState|replaceState)\(|\.insertAdjacentHTML\(|\bdocument\.write\(/;

// Markup held as text: an API that parses a string into nodes, or a navigable
// attribute spelt inside a string.
const MARKUP_TEXT = /\bDOMParser\b|\.createContextualFragment\(|\.setHTMLUnsafe\(|\.parseHTMLUnsafe\(|\bsrcdoc\b|\b(?:href|src|action|formaction|srcset|poster|cite)\s*=\s*(?:\\?["']|\$\{)/;

function propertyAssignmentsAndNavigations(): string[] {
  return v1Modules().flatMap(name => codeLines(name)
    .filter(({ text }) => PROPERTY_OR_NAVIGATION.test(text))
    .map(({ text }) => `${name}: ${text.trim()}`));
}

describe('v1 modules - where a link target is assigned', { tags: ['unit'] }, () => {
  it('NavigableAttribute_WhereverAV1ModuleSetsOneDirectly_IsFixedTextOrPassesThroughTheGuard', () => {
    // The whole inventory, so that a new direct assignment is a decision made
    // here and not a line that slipped past. el.js is the one module that sets
    // an attribute by a name held in a variable, and it does so twice: in el(),
    // which guards by name there, and in svgEl(), whose names come from a list
    // that holds no link target at all.
    expect(attributeAssignments()).toEqual([
      'el.js: an attribute whose name is not written in the source',
      'el.js: an attribute whose name is not written in the source',
      'file-ref.js: href - through the guard',
      "home-sections.js: action - fixed text 'callsign.html'",
      "shell.js: action - fixed text 'callsign.html'",
      'shell.js: href - through the guard',
    ]);
  });

  it('NavigableProperty_AcrossTheV1Modules_IsNeverAssignedAndThePageIsMovedOnlyToItsOwnAddress', () => {
    // No module assigns a link target through a DOM property or writes markup.
    // What remains moves the page to an address it already has: the service
    // worker reloads each window at that window's own URL, and the timeline
    // rewrites the year in the query of the current address, which the History
    // API confines to the page's origin.
    expect(propertyAssignmentsAndNavigations()).toEqual([
      'sw.js: await Promise.all(windows.map((client) => client.navigate(client.url).catch(() => null)));',
      "timeline-sections.js: view.history.replaceState(view.history.state, '', url.toString());",
      "timeline-sections.js: view.history.replaceState(view.history.state, '', url.toString());",
    ]);
  });

  it('AssignmentPatterns_GivenEachFormAnAssignmentTakes_RecogniseIt', () => {
    for (const source of [
      "  a.setAttribute('href', href);",
      "  a.setAttribute('href', neutraliseDisallowedScheme(jr.href));",
      "  form.setAttribute('action', 'callsign.html');",
      '  node.setAttribute(name, value);',
      "  use.setAttributeNS(XLINK, 'xlink:href', target);",
    ]) {
      expect(SET_ATTRIBUTE.test(source), source).toBe(true);
    }
    for (const source of ['a.href = target;', 'img.src = url;', 'form.action = next;', 'location = next;', 'window.location.href = next;', 'location.assign(next);', 'window.open(next);', 'host.innerHTML = markup;', 'host.insertAdjacentHTML("beforeend", markup);']) {
      expect(PROPERTY_OR_NAVIGATION.test(source), source).toBe(true);
    }
    for (const source of ['if (a.href === target) return;', 'const href = link.href;', 'const { location } = view;', "const params = new URLSearchParams(window.location.search);"]) {
      expect(PROPERTY_OR_NAVIGATION.test(source), source).toBe(false);
    }
  });

  it('MarkupText_AcrossTheV1Modules_IsNeverParsedIntoAPageAndNeverSpellsALinkTarget', () => {
    // A link target written inside a string of markup is assigned by whoever
    // parses the string, past el() altogether. No module parses markup, and
    // none holds a navigable attribute spelt inside a string.
    const found = v1Modules().flatMap(name => codeLines(name)
      .filter(({ text }) => MARKUP_TEXT.test(text))
      .map(({ text }) => `${name}: ${text.trim()}`));
    expect(found).toEqual([]);
    for (const source of ['const doc = new DOMParser().parseFromString(text, "text/html");', 'range.createContextualFragment(markup);', 'frame.srcdoc = page;', "const html = '<a href=\"' + target + '\">';", 'const html = `<img src=${url}>`;', "template.setHTMLUnsafe(markup);"]) {
      expect(MARKUP_TEXT.test(source), source).toBe(true);
    }
    for (const source of ["el('a', { class: cls || null, href }, label);", 'return element.outerHTML;', "const href = `callsign.html?c=${encodeURIComponent(cs)}`;"]) {
      expect(MARKUP_TEXT.test(source), source).toBe(false);
    }
  });

  it('CommittedV1Page_AcrossEveryNavigableAttributeItCarries_HoldsOnlyTargetsTheGuardAllows', () => {
    const pages = assertNonEmpty(fs.readdirSync(V1).filter(name => name.endsWith('.html')).sort(), 'committed v1 pages');
    const selector = NAVIGABLE_ATTRIBUTES.filter(name => !name.includes(':')).map(name => `[${name}]`).join(', ');
    const refused: string[] = [];
    let seen = 0;
    for (const page of pages) {
      const { document: parsedPage } = new JSDOM(fs.readFileSync(path.join(V1, page), 'utf8')).window;
      for (const node of parsedPage.querySelectorAll(selector)) {
        for (const name of NAVIGABLE_ATTRIBUTES) {
          const value = node.getAttribute(name);
          if (value === null) continue;
          seen += 1;
          // An inline image is the one target that is not an address: the
          // pages carry their icon as a data: image, which cannot run script.
          const inlineImage = name === 'href' && node.localName === 'link' && value.startsWith('data:image/');
          if (!inlineImage && !passesSchemeAllowlist(value)) refused.push(`${page}: <${node.localName} ${name}>`);
        }
      }
    }
    expect(seen).toBeGreaterThan(0);
    expect(refused).toEqual([]);
  });
});

// Every link target and form target a rendered home page carries.
function targetsOf(root: ParentNode): string[] {
  const targets: string[] = [];
  for (const node of root.querySelectorAll('*')) {
    for (const name of NAVIGABLE_ATTRIBUTES) {
      const value = node.getAttribute(name);
      if (value !== null) targets.push(`${name}=${value}`);
    }
  }
  return targets;
}

// Everything the home module can render: the sections on the page, then the
// registered sections that are on no page, so a link target built by any of
// its code is in front of these tests whether or not a page asks for it today.
function renderedHome(model: ReturnType<typeof defaultHomeModel>): HTMLElement {
  const root = document.createElement('div');
  renderHomeSections(root, model);
  renderHomeSections(root, model, Object.keys(HOME_SECTION_REGISTRY).filter(id => !HOME_SECTION_ORDER.includes(id)));
  return root;
}

// The targets the home page is written to carry, all fixed in its source.
const HOME_TARGETS = [
  'action=callsign.html',
  'href=callsign.html',
  'href=ofcom-foi-responses.html',
  'href=ofcom-open-data.html',
  'href=using-the-data.html',
];

// Every value of both corpora a guard must refuse, or that a page decodes into
// one: the values worth trying to get into a link target.
const HOSTILE_VALUES: readonly { name: string; value: string }[] = [
  ...LINK_TARGET_CORPUS.filter(entry => entry.verdict === 'refuse').map(entry => ({ name: entry.name, value: entry.value })),
  ...MARKUP_SPELT_CORPUS.map(entry => ({ name: entry.name, value: entry.written })),
];

describe('v1 home page - what can reach a link target', { tags: ['ui'] }, () => {
  it('HomePage_RenderedFromItsDefaultModel_CarriesOnlyTheTargetsWrittenInItsSource', () => {
    const model = defaultHomeModel();
    // The two lists are linked from their counts, which the defaults do not have.
    const lists = ['href=ofcom-open-data.html', 'href=ofcom-foi-responses.html'];
    expect([...new Set(targetsOf(renderedHome(model)))].sort()).toEqual(HOME_TARGETS.filter(target => !lists.includes(target)));
    const counted = { ...model, files: { ...model.files, lanes: [
      { lane: 'open-data' as const, count: 1, firstYear: 2019, lastYear: 2019 },
      { lane: 'foi' as const, count: 1, firstYear: 2011, lastYear: 2011 },
    ] } };
    expect([...new Set(targetsOf(renderedHome(counted)))].sort()).toEqual(HOME_TARGETS);
  });

  it('HomePage_WhenEveryTextFieldOfTheFetchedManifestIsAHostileValue_CarriesNoTargetBeyondItsOwn', () => {
    // holdings.json is the one fetched input the home page renders from. Each
    // hostile value is placed in every text field the manifest has at once.
    let parsedManifests = 0;
    for (const { name, value } of assertNonEmpty(HOSTILE_VALUES, 'hostile values')) {
      const holdings = parseHoldings({
        count: 2,
        heldStartYear: 2013,
        latestYear: 2026,
        latestDateIso: value,
        latestRegister: { vintage: value, records: 7 },
        publications: [
          { vintage: value, kind: value, letter: value, title: value, rows: 1, latest: false },
          { vintage: '2026-06-23', kind: 'register-snapshot', letter: value, title: value, rows: 2, latest: true },
        ],
        lanes: [{ lane: 'open-data', count: 1, firstYear: 2013, lastYear: 2026 }, { lane: 'foi', count: 1, firstYear: 2026, lastYear: 2026 }],
        milestones: [
          { start: value, end: value, range: true, label: value, citation: value, series: value },
          { start: '2018-10', end: '2018-10', range: false, label: value, citation: value, series: value },
        ],
      });
      if (holdings === null) continue;
      parsedManifests += 1;
      const home = renderedHome(enhanceHomeModel(defaultHomeModel(), holdings));
      // The hostile value did reach the page, as the register's date stated
      // as written in the words of a sentence.
      expect(home.querySelector('.files-newest')?.textContent, name).toContain(value);
      expect(home.querySelectorAll('.files-newest *'), name).toHaveLength(0);
      const targets = targetsOf(home);
      expect(targets.filter(target => !HOME_TARGETS.includes(target)), name).toEqual([]);
    }
    expect(parsedManifests).toBeGreaterThan(0);
  });

  it('HomePage_WhenTheLeadingFactNamesAHostileValueAsItsCallsign_LinksToALookupOfExactlyThatValueOnThisSite', () => {
    // The one target built around data. Whatever the callsign holds, it is
    // percent-encoded into the query of a page of this site.
    const page = 'https://record.example/index.html';
    for (const { name, value } of assertNonEmpty(HOSTILE_VALUES, 'hostile values')) {
      const base = defaultHomeModel();
      const root = renderedHome({ ...base, fromTheRecord: [{ headline: 'A fact', sentence: 'About a callsign.', callsign: value }] });
      const link = root.querySelector('[data-section="from-the-record"] a');
      if (link === null) throw new Error(`${name}: the leading fact rendered no link`);
      expect(link.getAttributeNames().sort(), name).toEqual(['class', 'href']);
      const resolved = new URL(link.getAttribute('href') ?? '', page);
      expect(resolved.origin, name).toBe(new URL(page).origin);
      expect(resolved.pathname, name).toBe('/callsign.html');
      expect(resolved.searchParams.get('c'), name).toBe(value);
      expect(targetsOf(root).filter(target => target.startsWith('href=') && !passesSchemeAllowlist(target.slice('href='.length))), name).toEqual([]);
    }
  });

  it('HomePage_WhenAnyOfItsLinksIsBuilt_GivesTheGuardTheTargetBeforeThePageHoldsIt', () => {
    // Every anchor on the rendered page holds a target the guard allows, so a
    // refused one would have become the inert '#' on its way in.
    const anchors = assertNonEmpty([...renderedHome(defaultHomeModel()).querySelectorAll('a')], 'home page links');
    expect(anchors.map(anchor => anchor.getAttribute('href') ?? '').filter(href => !passesSchemeAllowlist(href))).toEqual([]);
  });
});

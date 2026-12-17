// DESIGN.md checks for the ui pack's design-check `doc` mode (format: references/formats.md).
//
// A DESIGN.md has YAML front matter (tokens, in the Google DESIGN.md layout) and Markdown sections. This file holds
// a reader for the small YAML subset the front matter uses, the checks, and the reader of the `## Exceptions`
// section that `lint` uses too. Needs only Node.

import { MIN_TEXT_CONTRAST, contrastRatio, parseColor, ratioText, type Rgb } from './design-color.mts';
import { tierOf } from './design-rules.mts';

export type Gap = { file: string; line: number; kind: string; message: string };

// ---------------------------------------------------------------------------------------------------------------
// The YAML subset: nested maps by two-space (or any consistent) indentation, plain and quoted scalars, and flow
// lists of scalars. Flow maps, anchors, multi-line scalars and tabs are errors.

export type YNode = { line: number; value: string | string[] | YMap };
export type YMap = Map<string, YNode>;

export class YamlError extends Error {
  line: number;
  constructor(line: number, message: string) {
    super(message);
    this.line = line;
  }
}

type YLine = { no: number; indent: number; text: string };

function stripComment(text: string): string {
  let quote = '';
  for (let at = 0; at < text.length; at += 1) {
    const ch = text[at]!;
    if (quote !== '') {
      if (ch === '\\' && quote === '"') at += 1;
      else if (ch === quote) quote = '';
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '#' && (at === 0 || /\s/.test(text[at - 1]!))) {
      return text.slice(0, at);
    }
  }
  return text;
}

function unquote(raw: string, no: number): string {
  const first = raw[0];
  if (first !== '"' && first !== "'") return raw;
  if (raw.length < 2 || raw[raw.length - 1] !== first) throw new YamlError(no, `unterminated quote in ${raw}`);
  const body = raw.slice(1, -1);
  return first === '"' ? body.replace(/\\(["\\])/g, '$1') : body.replace(/''/g, "'");
}

function flowList(raw: string, no: number): string[] {
  if (!raw.endsWith(']')) throw new YamlError(no, 'a flow list must end with ] on the same line');
  const body = raw.slice(1, -1).trim();
  if (body === '') return [];
  const items: string[] = [];
  let current = '';
  let quote = '';
  for (const ch of body) {
    if (quote !== '') {
      current += ch;
      if (ch === quote) quote = '';
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
    } else if (ch === ',') {
      items.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  items.push(current);
  return items.map((item) => unquote(item.trim(), no));
}

function scalarOrList(raw: string, no: number): string | string[] {
  if (raw.startsWith('{')) throw new YamlError(no, 'flow maps ({...}) are not supported: use nested keys');
  if (raw.startsWith('[')) return flowList(raw, no);
  if (/^[&*!|>]/.test(raw)) throw new YamlError(no, `unsupported YAML syntax: ${raw[0]}`);
  return unquote(raw, no);
}

const KEY = /^("[^"]+"|'[^']+'|[A-Za-z0-9_][A-Za-z0-9_.-]*):(?:\s+(.*))?$/;

/** Parses the front matter body; `firstLine` is the file line number of its first line. */
export function parseYaml(body: string[], firstLine: number): YMap {
  const rows: YLine[] = [];
  body.forEach((raw, index) => {
    const no = firstLine + index;
    const text = stripComment(raw).trimEnd();
    if (text.trim() === '') return;
    if (/^\s*\t/.test(text)) throw new YamlError(no, 'tabs are not allowed for indentation');
    rows.push({ no, indent: text.length - text.trimStart().length, text: text.trim() });
  });
  let at = 0;
  const block = (indent: number): YMap => {
    const map: YMap = new Map();
    while (at < rows.length && rows[at]!.indent >= indent) {
      const row = rows[at]!;
      if (row.indent !== indent) throw new YamlError(row.no, 'inconsistent indentation');
      const match = KEY.exec(row.text);
      if (!match) throw new YamlError(row.no, `not a "key: value" line: ${row.text}`);
      const key = unquote(match[1]!, row.no);
      if (map.has(key)) throw new YamlError(row.no, `duplicate key ${key}`);
      at += 1;
      const rest = (match[2] ?? '').trim();
      if (rest !== '') {
        map.set(key, { line: row.no, value: scalarOrList(rest, row.no) });
      } else if (at < rows.length && rows[at]!.indent > indent) {
        map.set(key, { line: row.no, value: block(rows[at]!.indent) });
      } else {
        map.set(key, { line: row.no, value: '' });
      }
    }
    return map;
  };
  const top = block(0);
  if (at < rows.length) throw new YamlError(rows[at]!.no, 'inconsistent indentation');
  return top;
}

// ---------------------------------------------------------------------------------------------------------------
// Sections of the Markdown body.

const SECTION_ALIASES: Record<string, string> = {
  overview: 'overview',
  'brand & style': 'overview',
  colors: 'colors',
  typography: 'typography',
  layout: 'layout',
  'layout & spacing': 'layout',
  'elevation & depth': 'elevation',
  elevation: 'elevation',
  shapes: 'shapes',
  motion: 'motion',
  'motion & micro-interaction': 'motion',
  'motion & micro-interactions': 'motion',
  'voice & content strategy': 'voice',
  components: 'components',
  "do's and don'ts": 'dos-donts',
  exceptions: 'exceptions',
};

export const REQUIRED_SECTIONS: readonly [string, string][] = [
  ['overview', 'Overview'],
  ['colors', 'Colors'],
  ['typography', 'Typography'],
  ['layout', 'Layout'],
  ['shapes', 'Shapes'],
  ['motion', 'Motion'],
  ['components', 'Components'],
  ['dos-donts', "Do's and Don'ts"],
];

type Section = { key: string; title: string; line: number; lines: Array<[number, string]> };

function sectionsOf(lines: string[], firstLine: number): Section[] {
  const sections: Section[] = [];
  let fence = '';
  lines.forEach((text, index) => {
    const no = firstLine + index;
    const marker = /^\s*(```|~~~)/.exec(text);
    if (marker) {
      fence = fence === '' ? marker[1]! : fence === marker[1] ? '' : fence;
      return;
    }
    if (fence !== '') return;
    const heading = /^##\s+(.+?)\s*#*\s*$/.exec(text);
    if (heading) {
      const title = heading[1]!;
      const norm = title.toLowerCase().replace(/[\u2018\u2019]/g, "'");
      sections.push({ key: SECTION_ALIASES[norm] ?? norm, title, line: no, lines: [] });
    } else if (sections.length > 0) {
      sections[sections.length - 1]!.lines.push([no, text]);
    }
  });
  return sections;
}

// ---------------------------------------------------------------------------------------------------------------
// The checks.

const DIMENSION = /^-?(?:\d+|\d*\.\d+)(?:px|rem|em)$/;
const ZERO = /^0(?:\.0+)?$/;
const DURATION = /^(?:\d+|\d*\.\d+)ms$/;
const STATE_COLORS = new Set(['error', 'success', 'warning', 'info']);
const APPROVED = /^(\d{4})-(\d{2})-(\d{2}), by user$/;
const REF = /^\{([A-Za-z0-9_.-]+)\}$/;

export type DocOptions = { requireApproved: boolean };
export type DocReport = { gaps: Gap[]; notes: string[]; colors: number; typefaces: number };

function validDate(year: number, month: number, day: number): boolean {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function scalar(node: YNode | undefined): string | null {
  return node !== undefined && typeof node.value === 'string' ? node.value : null;
}

function submap(node: YNode | undefined): YMap | null {
  return node !== undefined && node.value instanceof Map ? node.value : null;
}

/** Splits a file into its front matter and body; null when there is no front matter block. */
export function splitFrontMatter(lines: string[]): { front: string[]; bodyStart: number } | null {
  if (lines[0]?.trim() !== '---') return null;
  const end = lines.findIndex((line, index) => index > 0 && line.trim() === '---');
  return end === -1 ? null : { front: lines.slice(1, end), bodyStart: end + 1 };
}

/** The `## Exceptions` entries: `- <rule-id>: <reason>`. */
export function readExceptions(text: string): Array<{ id: string; reason: string; line: number }> {
  const lines = text.split(/\r?\n/);
  const split = splitFrontMatter(lines);
  const start = split === null ? 0 : split.bodyStart;
  const section = sectionsOf(lines.slice(start), start + 1).find((entry) => entry.key === 'exceptions');
  if (section === undefined) return [];
  const found: Array<{ id: string; reason: string; line: number }> = [];
  for (const [line, text2] of section.lines) {
    const match = /^\s*[-*]\s+`?([A-Za-z0-9-]+)`?\s*:\s*(.*)$/.exec(text2);
    if (match) found.push({ id: match[1]!, reason: match[2]!.trim(), line });
  }
  return found;
}

/** The rule ids an approved exception covers: known reflex rules with a reason. */
export function exceptedRules(text: string): Set<string> {
  const ids = new Set<string>();
  for (const entry of readExceptions(text)) {
    if (tierOf(entry.id) === 'reflex' && entry.reason.length >= 8) ids.add(entry.id);
  }
  return ids;
}

export function checkDoc(text: string, file: string, options: DocOptions): DocReport {
  const gaps: Gap[] = [];
  const notes: string[] = [];
  const add = (line: number, kind: string, message: string): void => {
    gaps.push({ file, line, kind, message });
  };
  const lines = text.split(/\r?\n/);
  const split = splitFrontMatter(lines);
  const report = (colors: number, typefaces: number): DocReport => ({ gaps, notes, colors, typefaces });
  if (split === null) {
    add(1, 'front-matter', 'no YAML front matter: the file must start with a --- block that holds the tokens');
    return report(0, 0);
  }
  let tree: YMap;
  try {
    tree = parseYaml(split.front, 2);
  } catch (error) {
    if (!(error instanceof YamlError)) throw error;
    add(error.line, 'front-matter', error.message);
    return report(0, 0);
  }

  // Name and approval.
  if (!(scalar(tree.get('name')) ?? '').trim()) add(1, 'missing-name', 'the front matter has no name');
  const approvedNode = tree.get('approved');
  const approved = scalar(approvedNode) ?? '';
  const approvedMatch = APPROVED.exec(approved);
  if (approvedNode !== undefined && approved !== '' && (!approvedMatch || !validDate(+approvedMatch[1]!, +approvedMatch[2]!, +approvedMatch[3]!))) {
    add(approvedNode.line, 'front-matter', 'approved must read "approved: <YYYY-MM-DD>, by user" with a real date');
  } else if (options.requireApproved && approvedMatch === null) {
    add(approvedNode?.line ?? 1, 'unapproved', 'DESIGN.md is not approved: the front matter needs "approved: <YYYY-MM-DD>, by user"');
  } else if (approvedMatch === null) {
    notes.push('not approved yet (approved: is empty or missing)');
  }

  // Tokens.
  const paths = new Set<string>();
  const walk = (map: YMap, prefix: string): void => {
    for (const [key, node] of map) {
      paths.add(prefix + key);
      if (node.value instanceof Map) walk(node.value, `${prefix}${key}.`);
    }
  };
  walk(tree, '');
  const colors = submap(tree.get('colors'));
  const colorValues = new Map<string, Rgb>();
  let namedColors = 0;
  if (colors === null) {
    add(tree.get('colors')?.line ?? 1, 'missing-colors', 'the front matter has no colors: group');
  } else {
    for (const [key, node] of colors) {
      const value = scalar(node);
      const parsed = value === null ? null : parseColor(value);
      if (parsed === null) add(node.line, 'token', `colors.${key}: "${value ?? '(a group)'}" is not a color (use #hex, rgb(), hsl() or oklch())`);
      else colorValues.set(key, parsed);
      if (!key.startsWith('on-') && !STATE_COLORS.has(key)) namedColors += 1;
    }
    if (!colors.has('primary')) add(tree.get('colors')!.line, 'missing-primary', 'colors has no primary color: name the main action color primary');
    if (namedColors < 4 || namedColors > 6) {
      add(tree.get('colors')!.line, 'color-count', `colors holds ${namedColors} named colors; use four to six (on-* and state colors do not count)`);
    }
  }

  const families = new Set<string>();
  const typography = submap(tree.get('typography'));
  if (typography === null || typography.size === 0) {
    add(tree.get('typography')?.line ?? 1, 'missing-typography', 'the front matter has no typography: tokens');
  } else {
    for (const [key, node] of typography) {
      const props = submap(node);
      if (props === null) {
        add(node.line, 'token', `typography.${key} must be a group with fontFamily, fontSize and fontWeight`);
        continue;
      }
      const family = (scalar(props.get('fontFamily')) ?? '').trim();
      const size = scalar(props.get('fontSize')) ?? '';
      const weight = scalar(props.get('fontWeight')) ?? '';
      if (family === '') add(node.line, 'token', `typography.${key}: fontFamily is missing`);
      else families.add(family.toLowerCase());
      if (!DIMENSION.test(size)) add(props.get('fontSize')?.line ?? node.line, 'token', `typography.${key}.fontSize: "${size}" is not a dimension (px, rem or em)`);
      if (!/^[1-9]00$/.test(weight)) add(props.get('fontWeight')?.line ?? node.line, 'token', `typography.${key}.fontWeight: "${weight}" is not a weight from 100 to 900`);
      const lineHeight = scalar(props.get('lineHeight'));
      if (lineHeight !== null && lineHeight !== '' && !DIMENSION.test(lineHeight) && !/^(?:\d+|\d*\.\d+)$/.test(lineHeight)) {
        add(props.get('lineHeight')!.line, 'token', `typography.${key}.lineHeight: "${lineHeight}" is not a number or a dimension`);
      }
      const spacing = scalar(props.get('letterSpacing'));
      if (spacing !== null && spacing !== '' && !DIMENSION.test(spacing) && !ZERO.test(spacing)) {
        add(props.get('letterSpacing')!.line, 'token', `typography.${key}.letterSpacing: "${spacing}" is not a dimension`);
      }
    }
    if (families.size > 2) add(tree.get('typography')!.line, 'typeface-count', `typography uses ${families.size} typefaces; use at most two`);
  }

  for (const group of ['rounded', 'spacing'] as const) {
    const map = submap(tree.get(group));
    if (map === null || map.size === 0) {
      add(tree.get(group)?.line ?? 1, `missing-${group}`, `the front matter has no ${group}: tokens`);
      continue;
    }
    for (const [key, node] of map) {
      const value = scalar(node);
      const ok = value !== null && (DIMENSION.test(value) || ZERO.test(value) || (group === 'spacing' && /^(?:\d+|\d*\.\d+)$/.test(value)));
      if (!ok) add(node.line, 'token', `${group}.${key}: "${value ?? '(a group)'}" is not a dimension`);
    }
  }

  const motion = submap(tree.get('motion'));
  if (motion === null || motion.size === 0) {
    add(tree.get('motion')?.line ?? 1, 'missing-motion', 'the front matter has no motion: tokens');
  } else {
    for (const [key, node] of motion) {
      const props = submap(node);
      const duration = props === null ? '' : (scalar(props.get('duration')) ?? '');
      if (!DURATION.test(duration)) add(node.line, 'token', `motion.${key}.duration: "${duration}" is not a duration in ms`);
      const delay = props === null ? null : scalar(props.get('delay'));
      if (delay !== null && delay !== '' && !DURATION.test(delay)) add(props!.get('delay')!.line, 'token', `motion.${key}.delay: "${delay}" is not a duration in ms`);
      if (props !== null && !(scalar(props.get('timingFunction')) ?? '').trim()) add(node.line, 'token', `motion.${key}.timingFunction is missing`);
    }
  }

  // Components: references resolve, and every declared text and background pair has enough contrast.
  const components = submap(tree.get('components'));
  const resolveColor = (value: string | null): Rgb | null => {
    if (value === null) return null;
    const ref = REF.exec(value);
    if (ref) {
      const name = ref[1]!.startsWith('colors.') ? ref[1]!.slice('colors.'.length) : null;
      return name === null ? null : (colorValues.get(name) ?? null);
    }
    return parseColor(value);
  };
  const pair = (label: string, bg: Rgb | null, fg: Rgb | null, line: number): void => {
    if (bg === null || fg === null) return;
    if (bg.a < 1 || fg.a < 1) {
      notes.push(`${label}: contrast not computed (a color has alpha)`);
      return;
    }
    const ratio = contrastRatio(bg, fg);
    if (ratio < MIN_TEXT_CONTRAST) add(line, 'contrast', `${label}: contrast ${ratioText(ratio)}:1 is below 4.5:1`);
  };
  if (components === null || components.size === 0) {
    add(tree.get('components')?.line ?? 1, 'missing-components', 'the front matter has no components: tokens');
  } else {
    for (const [name, node] of components) {
      const props = submap(node);
      if (props === null) {
        add(node.line, 'token', `components.${name} must be a group of properties`);
        continue;
      }
      for (const [prop, value] of props) {
        const raw = scalar(value);
        const ref = raw === null ? null : REF.exec(raw);
        if (ref && !paths.has(ref[1]!)) add(value.line, 'broken-ref', `components.${name}.${prop}: ${raw} does not name a token`);
        if ((prop === 'backgroundColor' || prop === 'textColor') && raw !== null && !ref && parseColor(raw) === null) {
          add(value.line, 'token', `components.${name}.${prop}: "${raw}" is not a color`);
        }
      }
      const bgNode = props.get('backgroundColor');
      const fgNode = props.get('textColor');
      if (bgNode !== undefined && fgNode !== undefined) {
        pair(`components.${name}`, resolveColor(scalar(bgNode)), resolveColor(scalar(fgNode)), fgNode.line);
      }
    }
  }
  if (colors !== null) {
    for (const [key, node] of colors) {
      if (key.startsWith('on-') && colorValues.has(key.slice(3))) {
        pair(`colors.${key} on colors.${key.slice(3)}`, colorValues.get(key.slice(3))!, colorValues.get(key) ?? null, node.line);
      }
    }
  }

  // Sections, bans and exceptions.
  const sections = sectionsOf(lines.slice(split.bodyStart), split.bodyStart + 1);
  for (const [key, title] of REQUIRED_SECTIONS) {
    const found = sections.filter((entry) => entry.key === key);
    if (found.length === 0) add(split.bodyStart + 1, 'section', `missing section ## ${title}`);
    else if (found.length > 1) add(found[1]!.line, 'section', `duplicate section ## ${found[1]!.title}`);
  }
  const bans = sections.find((entry) => entry.key === 'dos-donts');
  if (bans !== undefined) {
    let count = 0;
    for (const [line, entryText] of bans.lines) {
      const ban = /^\s*[-*]\s+\*{0,2}don['\u2019]?t\b/i.exec(entryText);
      if (!ban) continue;
      count += 1;
      if (!/\bwhy:\s*\S.{2,}/i.test(entryText)) add(line, 'ban-reason', 'a ban needs a reason: "- Don\'t: <what> \u2014 why: <reason>"');
    }
    if (count === 0) add(bans.line, 'no-bans', "Do's and Don'ts holds no ban; add at least one \"- Don't: <what> \u2014 why: <reason>\"");
  }
  for (const entry of readExceptions(text)) {
    const tier = tierOf(entry.id);
    if (tier === null) add(entry.line, 'unknown-rule', `exception ${entry.id} is not a lint rule id (see references/lint-rules.md)`);
    else if (tier === 'floor') add(entry.line, 'floor-exception', `${entry.id} is a floor rule: no exception is possible`);
    else if (tier === 'finish') add(entry.line, 'finish-exception', `${entry.id} is a finish rule: it never blocks, so it needs no exception`);
    else if (entry.reason.length < 8) add(entry.line, 'exception-reason', `exception ${entry.id} needs a reason (at least 8 characters)`);
  }
  return report(namedColors, families.size);
}

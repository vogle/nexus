// The lint rules of the ui pack's design-check `lint` mode. Each rule has an id and a tier (design-rules.mts, and
// references/lint-rules.md lists the same ones). A rule reads class strings, markup text and CSS declarations; it
// cannot see styles built at run time. Needs only Node.

import { MIN_TEXT_CONTRAST, contrastRatio, parseColor, ratioText } from './design-color.mts';
import {
  Lines, buildTree, classesOf, cssOf, maskComments, scanTagsChecked, textRuns, type Block, type Node, type Tag,
} from './design-markup.mts';
import { tierOf, type Tier } from './design-rules.mts';

export type SourceFile = { path: string; text: string };
export type Finding = { file: string; line: number; rule: string; tier: Tier; message: string };

export const EXTENSIONS = ['.html', '.css', '.scss', '.jsx', '.tsx', '.vue', '.svelte', '.astro'] as const;

const TOKEN_FILE = /(?:^|[\\/])(?:tokens?|theme|colors?|variables|design-tokens)\.(?:css|scss)$/i;
const RAW_COLOR = /(?<![\w&])#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|oklch)\(/;
const SNIPPET = 50;

const snippet = (text: string): string => (text.length > SNIPPET ? `${text.slice(0, SNIPPET)}...` : text);

type Ctx = {
  file: string;
  text: string;
  masked: string;
  ext: string;
  lines: Lines;
  tags: Tag[];
  tree: Node;
  blocks: Block[];
  out: Finding[];
  add: (rule: string, line: number, message: string) => void;
};

const classTokens = (classes: string): string[] => classes.split(' ').filter((token) => token !== '');
const hasToken = (classes: string, pattern: RegExp): boolean => classTokens(classes).some((token) => pattern.test(token));
const bare = (token: string): string => token.replace(/^(?:[a-z0-9-]+:)+/, '').replace(/^!/, '');

// ---------------------------------------------------------------------------------------------------------------
// Floor

function gradientText(ctx: Ctx): void {
  for (const tag of ctx.tags) {
    if (tag.closing) continue;
    const tokens = classTokens(classesOf(tag)).map(bare);
    if (tokens.includes('bg-clip-text') && tokens.some((t) => /^bg-(?:gradient-to-|linear-)/.test(t))) {
      ctx.add('gradient-text', ctx.lines.of(tag.start), `<${tag.name}> fills text with a gradient (bg-clip-text with a gradient)`);
    }
  }
  for (const block of ctx.blocks) {
    const clip = block.decls.find((d) => /^(?:-webkit-)?background-clip$/.test(d.prop) && /\btext\b/.test(d.value));
    const fill = block.decls.some((d) => /^background(?:-image)?$/.test(d.prop) && /gradient\(/.test(d.value));
    if (clip !== undefined && fill) ctx.add('gradient-text', clip.line, `${snippet(block.selector)}: text filled with a gradient (background-clip: text)`);
  }
}

function loremIpsum(ctx: Ctx): void {
  const found = /\blorem ipsum\b|\bdolor sit amet\b|\bconsectetur adipiscing\b/i.exec(ctx.masked);
  if (found) ctx.add('lorem-ipsum', ctx.lines.of(found.index), `lorem ipsum filler: "${found[0]}"`);
}

function lowContrast(ctx: Ctx): void {
  for (const block of ctx.blocks) {
    const fg = block.decls.find((d) => d.prop === 'color');
    const bg = block.decls.find((d) => d.prop === 'background-color' || (d.prop === 'background' && !/gradient|url\(/.test(d.value)));
    if (fg === undefined || bg === undefined) continue;
    const front = parseColor(fg.value);
    const back = parseColor(bg.value);
    if (front === null || back === null || front.a < 1 || back.a < 1) continue;
    const ratio = contrastRatio(front, back);
    if (ratio < MIN_TEXT_CONTRAST) {
      ctx.add('low-contrast-text', fg.line, `${snippet(block.selector)}: ${fg.value} on ${bg.value} is ${ratioText(ratio)}:1, below 4.5:1`);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Reflex

const DEFAULT_HEX = new Set(['#6366f1', '#4f46e5', '#4338ca', '#8b5cf6', '#7c3aed', '#6d28d9', '#a855f7', '#9333ea']);
const DEFAULT_OKLCH: Array<[number, number, number]> = [[0.585, 0.233, 277.117], [0.511, 0.262, 276.966], [0.606, 0.25, 292.717], [0.541, 0.281, 293.009]];
const INDIGO_CLASS = /^(?:bg|text|border|ring|from|via|to|fill|stroke|outline|accent|shadow)-(?:indigo|violet|purple)-[4-7]00$/;

function isDefaultOklch(value: string): boolean {
  for (const m of value.matchAll(/oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)/gi)) {
    const l = Number(m[1]) / (m[2] === '%' ? 100 : 1);
    const c = Number(m[3]);
    const h = Number(m[4]);
    if (DEFAULT_OKLCH.some(([dl, dc, dh]) => Math.abs(l - dl) < 0.006 && Math.abs(c - dc) < 0.006 && Math.abs(h - dh) < 0.6)) return true;
  }
  return false;
}

function defaultIndigo(ctx: Ctx): void {
  let first = 0;
  let what = '';
  let count = 0;
  const hit = (line: number, text: string): void => {
    if (count === 0) {
      first = line;
      what = text;
    }
    count += 1;
  };
  for (const tag of ctx.tags) {
    if (tag.closing) continue;
    for (const token of classTokens(classesOf(tag)).map(bare)) if (INDIGO_CLASS.test(token)) hit(ctx.lines.of(tag.start), token);
  }
  for (const m of ctx.masked.matchAll(/(?<![\w&])#[0-9a-fA-F]{6}\b/g)) {
    const before = ctx.masked.slice(Math.max(0, m.index - 16), m.index);
    if (DEFAULT_HEX.has(m[0].toLowerCase()) && !/(?:href\s*=\s*["']?|url\(\s*["']?)$/i.test(before)) hit(ctx.lines.of(m.index), m[0]);
  }
  for (const m of ctx.masked.matchAll(/oklch\([^)]*\)/gi)) if (isDefaultOklch(m[0])) hit(ctx.lines.of(m.index), m[0]);
  if (count > 0) ctx.add('default-indigo-primary', first, `the framework default indigo or violet (${what}${count > 1 ? `, ${count} uses` : ''})`);
}

const NAME_PATTERNS: RegExp[] = [
  /\b(?:john|jane)\s+(?:doe|smith)\b/i,
  /\bacme\s+(?:inc|corp|corporation|co|labs)\b/i,
  /\bfoo bar\b/i,
  /\b(?:john|jane)@example\.(?:com|org)\b/i,
  /\(555\)\s*\d{3}-\d{4}|\b555-\d{3}-\d{4}\b|\b123-456-7890\b/,
  /홍길동|김철수|김영희/,
  /山田\s*太郎|テスト\s*太郎/,
];

function placeholderNames(ctx: Ctx): void {
  for (const pattern of NAME_PATTERNS) {
    const found = pattern.exec(ctx.masked);
    if (found) {
      ctx.add('placeholder-names', ctx.lines.of(found.index), `placeholder name or number: "${found[0]}"`);
      return;
    }
  }
}

function rawColor(ctx: Ctx): void {
  if (TOKEN_FILE.test(ctx.file)) return;
  let first = 0;
  let what = '';
  let count = 0;
  const hit = (line: number, text: string): void => {
    if (count === 0) {
      first = line;
      what = text;
    }
    count += 1;
  };
  for (const block of ctx.blocks) {
    for (const decl of block.decls) {
      if (decl.prop.startsWith('--') || !RAW_COLOR.test(decl.value.replace(/url\([^)]*\)/gi, ''))) continue;
      hit(decl.line, `${decl.prop}: ${snippet(decl.value)}`);
    }
  }
  for (const tag of ctx.tags) {
    if (tag.closing) continue;
    for (const token of classTokens(classesOf(tag))) {
      const m = /-\[(?:#[0-9a-fA-F]{3,8}|(?:rgba?|hsla?|oklch)\([^\]]*\))\]/.exec(token);
      if (m) hit(ctx.lines.of(tag.start), token);
    }
  }
  if (ctx.ext !== '.css' && ctx.ext !== '.scss') {
    const style = /\b(?:color|backgroundColor|background|borderColor|fill|stroke)\s*:\s*(['"])(#[0-9a-fA-F]{3,8}|(?:rgba?|hsla?)\([^'"]*\))\1/g;
    for (const m of ctx.masked.matchAll(style)) hit(ctx.lines.of(m.index), m[0]);
  }
  if (count > 0) ctx.add('raw-color', first, `a raw color outside the tokens (${what}${count > 1 ? `, ${count} uses` : ''})`);
}

function identicalCards(ctx: Ctx): void {
  const visit = (node: Node): void => {
    let run = 1;
    for (let i = 1; i <= node.children.length; i += 1) {
      const prev = node.children[i - 1]!;
      const cur = node.children[i];
      const same = cur !== undefined && cur.classes === prev.classes && cur.name === prev.name;
      if (same) {
        run += 1;
        continue;
      }
      const card = classTokens(prev.classes).length >= 3 && /\b(?:rounded|shadow|border|card)/.test(prev.classes);
      if (run >= 3 && card) {
        ctx.add('identical-card-row', ctx.lines.of(node.children[i - run]!.start), `${run} sibling <${prev.name}> cards share one class string ("${snippet(prev.classes)}")`);
      }
      run = 1;
    }
    for (const child of node.children) visit(child);
  };
  visit(ctx.tree);
}

function eyebrowLabels(ctx: Ctx): void {
  let pairs = 0;
  let headings = 0;
  let first = 0;
  const isEyebrow = (n: Node): boolean => {
    const tokens = classTokens(n.classes).map(bare);
    return tokens.includes('uppercase') && tokens.some((t) => /^tracking-(?:wide|wider|widest|\[)/.test(t)) &&
      tokens.some((t) => /^text-(?:xs|sm|\[(?:9|10|11|12|13)px\])$/.test(t));
  };
  const visit = (node: Node): void => {
    node.children.forEach((child, index) => {
      if (/^h[1-4]$/i.test(child.name)) {
        headings += 1;
        const before = node.children[index - 1];
        if (before !== undefined && isEyebrow(before)) {
          if (pairs === 0) first = before.start;
          pairs += 1;
        }
      }
      visit(child);
    });
  };
  visit(ctx.tree);
  if (pairs >= 3 && pairs / headings >= 0.5) ctx.add('eyebrow-labels', ctx.lines.of(first), `${pairs} of ${headings} headings have a small uppercase label above them`);
}

const ENTRANCE_CLASS = /^(?:animate-(?:fade-?in(?:-up|-down)?|fade-?up|slide-?(?:up|in)|in)|fade-in-up|fade-up|slide-up)$/;

function uniformEntrance(ctx: Ctx): void {
  const counts = new Map<string, { n: number; line: number }>();
  const bump = (key: string, line: number): void => {
    const entry = counts.get(key);
    if (entry) entry.n += 1;
    else counts.set(key, { n: 1, line });
  };
  for (const tag of ctx.tags) {
    if (tag.closing) continue;
    const line = ctx.lines.of(tag.start);
    for (const token of classTokens(classesOf(tag)).map(bare)) if (ENTRANCE_CLASS.test(token)) bump(token, line);
    const aos = tag.attrs.find((a) => a.name === 'data-aos');
    if (aos !== undefined) bump(`data-aos=${aos.value.replace(/["']/g, '')}`, line);
    const raw = ctx.text.slice(tag.start, tag.end);
    if (/\binitial=\{\{\s*opacity:\s*0/.test(raw)) bump('initial={{ opacity: 0 }}', line);
  }
  for (const [key, { n, line }] of counts) {
    if (n >= 4) {
      ctx.add('uniform-entrance-animation', line, `the same entrance animation (${key}) on ${n} elements`);
      return;
    }
  }
}

function glassmorphism(ctx: Ctx): void {
  for (const tag of ctx.tags) {
    if (tag.closing) continue;
    const tokens = classTokens(classesOf(tag)).map(bare);
    const blur = tokens.some((t) => /^backdrop-blur/.test(t));
    const clear = tokens.some((t) => /^bg-(?:white|black|[a-z]+-\d{2,3})\/(?:\d{1,2}|\[0?\.\d+\])$/.test(t) && !/\/(?:[5-9]\d|100)$/.test(t));
    if (blur && clear) ctx.add('glassmorphism', ctx.lines.of(tag.start), `<${tag.name}> blurs the backdrop under a translucent fill`);
  }
  for (const block of ctx.blocks) {
    const blur = block.decls.find((d) => /^(?:-webkit-)?backdrop-filter$/.test(d.prop) && /blur\(/.test(d.value));
    const fill = block.decls.find((d) => /^background(?:-color)?$/.test(d.prop));
    const color = fill === undefined ? null : parseColor(fill.value);
    if (blur !== undefined && color !== null && color.a < 0.6) ctx.add('glassmorphism', blur.line, `${snippet(block.selector)}: backdrop blur under a translucent fill`);
  }
}

const CHECK_CIRCLE = /^(?:CheckCircle2?|CircleCheck(?:Big)?|BadgeCheck|FaCheckCircle|HiCheckCircle|IconCircleCheck|CheckCircleIcon|CheckCircleFill)$/;

function checkCircleMarker(ctx: Ctx): void {
  let count = 0;
  let first = 0;
  const visit = (node: Node): void => {
    if (node.name.toLowerCase() === 'li') {
      const lead = node.children[0];
      if (lead !== undefined && CHECK_CIRCLE.test(lead.name)) {
        if (count === 0) first = node.start;
        count += 1;
      }
    }
    node.children.forEach(visit);
  };
  visit(ctx.tree);
  if (count >= 3) ctx.add('check-circle-marker', ctx.lines.of(first), `${count} list items start with a check in a circle`);
}

function stepsNotSequence(ctx: Ctx): void {
  const labels: Array<{ n: number; start: number; pad: boolean }> = [];
  for (const run of textRuns(ctx.masked, ctx.tags)) {
    const m = /^(?:(0\d)|step\s+(\d{1,2}))$/i.exec(run.text);
    if (m) labels.push({ n: Number(m[1] ?? m[2]), start: run.start, pad: m[1] !== undefined });
  }
  if (labels.length < 3) return;
  const ordered = labels.every((label, index) => label.n === index + 1);
  if (!ordered) {
    ctx.add('steps-not-sequence', ctx.lines.of(labels[0]!.start), `step labels read ${labels.map((l) => (l.pad ? String(l.n).padStart(2, '0') : l.n)).join(', ')}, not 1, 2, 3 in order`);
  }
}

const GENERIC_FONT = /^(?:serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-[a-z-]+|-apple-system|blinkmacsystemfont|inherit|initial|unset|revert|emoji|math|fangsong|segoe ui|helvetica neue|helvetica|arial)$/i;

/** The font names a file asks for: the first family of each stack, Google Fonts URLs and next/font imports. */
export function fontsOf(ctx: Pick<Ctx, 'masked' | 'blocks' | 'lines'>): Array<{ name: string; line: number }> {
  const found: Array<{ name: string; line: number }> = [];
  const push = (raw: string, line: number): void => {
    const name = raw.trim().replace(/^["']|["']$/g, '').replace(/\+/g, ' ');
    if (name !== '' && !/^var\(|^\$|^\{/.test(name) && !GENERIC_FONT.test(name)) found.push({ name: name.toLowerCase(), line });
  };
  for (const block of ctx.blocks) {
    for (const decl of block.decls) {
      if (decl.prop !== 'font-family') continue;
      push(decl.value.split(',')[0]!, decl.line);
    }
  }
  for (const m of ctx.masked.matchAll(/family=([A-Za-z0-9+]+)/g)) push(m[1]!, ctx.lines.of(m.index));
  for (const m of ctx.masked.matchAll(/\bfontFamily\s*:\s*(['"])([^'"]+)\1/g)) push(m[2]!.split(',')[0]!, ctx.lines.of(m.index));
  for (const m of ctx.masked.matchAll(/font-\[['"]?([A-Za-z][A-Za-z0-9_ ]*)/g)) push(m[1]!.replace(/_/g, ' '), ctx.lines.of(m.index));
  for (const m of ctx.masked.matchAll(/import\s*\{([^}]*)\}\s*from\s*['"]next\/font\/google['"]/g)) {
    for (const name of m[1]!.split(',')) push(name.trim().split(/\s+as\s+/)[0]!.replace(/_/g, ' '), ctx.lines.of(m.index));
  }
  return found;
}

// Stock marketing phrases, written for this pack: one list per language of the UI copy.
const STOCK: Record<'en' | 'ko' | 'ja', RegExp[]> = {
  en: [
    /\bunleash the power\b/i, /\bunlock the (?:full )?potential\b/i, /\btake (?:your \w+ )?to the next level\b/i, /\bseamless experience\b/i,
    /\bgame[- ]changer\b/i, /\bsupercharge\b/i, /\brevolutioni[sz]e the way\b/i, /\ball-in-one platform\b/i, /\bcutting-edge\b/i,
    /\bnext-generation\b/i, /\bin today'?s fast-paced world\b/i, /\belevate your\b/i, /\bwelcome to the future of\b/i,
  ],
  ko: [
    /혁신적인 솔루션/, /차원이 다른/, /한 단계 (?:더 )?(?:도약|업그레이드|높)/, /새로운 경험을 선사/, /무한한 가능성/, /게임 ?체인저/,
    /원스톱 솔루션/, /모든 것을 한 곳에서/, /최고의 경험을 (?:제공|선사)/, /미래를 만나/, /비즈니스를 (?:한 단계|성장시)/,
  ],
  ja: [
    /革新的なソリューション/, /次のレベルへ/, /ビジネスを加速/, /シームレスな体験/, /無限の可能性/, /ゲームチェンジャー/,
    /ワンストップ(?:ソリューション)?/, /あらゆるニーズに/, /最先端の技術/, /新しい体験をお届け/, /未来を切り拓/,
  ],
};

function stockCopy(ctx: Ctx): void {
  for (const lang of ['en', 'ko', 'ja'] as const) {
    for (const pattern of STOCK[lang]) {
      const found = pattern.exec(ctx.masked);
      if (found) {
        ctx.add(`stock-copy-${lang}`, ctx.lines.of(found.index), `stock marketing phrase: "${found[0]}"`);
        break;
      }
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Finish

const EMOJI = /[\u{1F680}\u{2728}\u{26A1}\u{1F525}\u{1F4A1}\u{1F3AF}\u{1F389}\u{1F6E1}\u{1F31F}\u{1F48E}\u{1F916}\u{1F4AA}\u{1F4C8}\u{1F512}]/u;

function emojiIcons(ctx: Ctx): void {
  for (const run of textRuns(ctx.masked, ctx.tags)) {
    const found = EMOJI.exec(run.text);
    if (found) {
      ctx.add('emoji-icons', ctx.lines.of(run.start), `an emoji used as an icon: ${found[0]}`);
      return;
    }
  }
}

function centerEverything(ctx: Ctx): void {
  let count = 0;
  let first = 0;
  for (const tag of ctx.tags) {
    if (tag.closing) continue;
    if (classTokens(classesOf(tag)).map(bare).includes('text-center')) {
      if (count === 0) first = ctx.lines.of(tag.start);
      count += 1;
    }
  }
  for (const block of ctx.blocks) {
    for (const decl of block.decls) {
      if (decl.prop === 'text-align' && /^center\b/.test(decl.value)) {
        if (count === 0) first = decl.line;
        count += 1;
      }
    }
  }
  if (count >= 6) ctx.add('center-everything', first, `${count} elements center their text`);
}

function pureBlack(ctx: Ctx): void {
  for (const tag of ctx.tags) {
    if (!tag.closing && classTokens(classesOf(tag)).map(bare).includes('text-black')) {
      ctx.add('pure-black', ctx.lines.of(tag.start), 'text-black uses pure black for text');
      return;
    }
  }
  for (const block of ctx.blocks) {
    const decl = block.decls.find((d) => d.prop === 'color' && /^(?:#0{3}|#0{6}|black|rgb\(\s*0\s*[, ]\s*0\s*[, ]\s*0\s*\))$/i.test(d.value));
    if (decl) {
      ctx.add('pure-black', decl.line, `${snippet(block.selector)}: color ${decl.value} is pure black`);
      return;
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------

const FILE_RULES: Array<(ctx: Ctx) => void> = [
  gradientText, loremIpsum, lowContrast, defaultIndigo, placeholderNames, rawColor, identicalCards, eyebrowLabels,
  uniformEntrance, glassmorphism, checkCircleMarker, stepsNotSequence, stockCopy, emojiIcons, centerEverything, pureBlack,
];

function extensionOf(path: string): string {
  const dot = path.lastIndexOf('.');
  return dot === -1 ? '' : path.slice(dot).toLowerCase();
}

/** Runs every rule over the files; the typeface count is the one rule that reads all of them together. */
export function lintFiles(files: readonly SourceFile[]): { findings: Finding[]; unread: string[] } {
  const out: Finding[] = [];
  const unread: string[] = [];
  const fonts = new Map<string, { file: string; line: number }>();
  for (const file of files) {
    const ext = extensionOf(file.path);
    const masked = maskComments(file.text);
    const scanned = ext === '.css' || ext === '.scss' ? { tags: [], complete: true } : scanTagsChecked(masked);
    const tags = scanned.tags;
    if (!scanned.complete) unread.push(file.path);
    const ctx: Ctx = {
      file: file.path,
      text: file.text,
      masked,
      ext,
      lines: new Lines(file.text),
      tags,
      tree: buildTree(tags),
      blocks: cssOf(file.text, ext, tags),
      out,
      add: (rule, line, message) => {
        out.push({ file: file.path, line, rule, tier: tierOf(rule)!, message });
      },
    };
    for (const rule of FILE_RULES) rule(ctx);
    for (const font of fontsOf(ctx)) if (!fonts.has(font.name)) fonts.set(font.name, { file: file.path, line: font.line });
  }
  if (fonts.size > 2) {
    const at = [...fonts.values()][2]!;
    out.push({
      file: at.file, line: at.line, rule: 'font-count', tier: tierOf('font-count')!,
      message: `${fonts.size} typefaces in use (${[...fonts.keys()].join(', ')}); use at most two`,
    });
  }
  out.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line || (a.rule < b.rule ? -1 : 1)));
  return { findings: out, unread };
}

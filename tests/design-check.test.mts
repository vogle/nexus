// Tests for the ui pack's design-check script (skills/nexus-ui/scripts/design-check.mts): the doc, sketch and lint
// modes, the rule list shared with references/lint-rules.md, the colors, the YAML subset and the exit codes.
// Run: node --test tests/design-check.test.mts

import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after as afterAll, before as beforeAll, describe, test } from 'node:test';

import { MIN_TEXT_CONTRAST, contrastRatio, parseColor, ratioText } from '../skills/nexus-ui/scripts/design-color.mts';
import { cssBlocks, cssWork, decodeEntities, scanTags, scanWork } from '../skills/nexus-ui/scripts/design-markup.mts';
import { checkSketch, run, sketchWork } from '../skills/nexus-ui/scripts/design-check.mts';
import { lintFiles } from '../skills/nexus-ui/scripts/design-lint.mts';
import { parseYaml, YamlError } from '../skills/nexus-ui/scripts/design-doc.mts';
import { RULES, tierOf } from '../skills/nexus-ui/scripts/design-rules.mts';
import { windowsSkip } from './helpers/platform.mts';
import { read, repoPath, subtest } from './helpers/packs.mts';
import { spawnScript } from './helpers/checks.mts';

const SCRIPT = repoPath('skills', 'nexus-ui', 'scripts', 'design-check.mts');
const SAMPLE = repoPath('tests', 'fixtures', 'ui', 'sample');
const LINT = repoPath('tests', 'fixtures', 'ui', 'lint');
const DESIGN = read(join(SAMPLE, 'DESIGN.md'));
// The token block every sketch starts with: the first <style> element of a test page, so a test about something else
// does not also trip token-block.
const ROOT = ':root { --color-paper: #F7F4EC; --color-ink: #1A1D1F; --color-primary: #0F4C5C; --color-on-primary: #ffffff; --font-display: "Fraunces", serif; --font-text: "Source Sans 3", sans-serif; --radius-sm: 2px; --space-md: 16px; }';
const TOKEN_STYLE = `<style>${ROOT}</style>`;

let work = '';
beforeAll(() => {
  work = mkdtempSync(join(tmpdir(), 'design-check-'));
});
afterAll(() => {
  rmSync(work, { recursive: true, force: true });
});

let counter = 0;
function put(name: string, text: string | Buffer): string {
  counter += 1;
  const dir = join(work, String(counter));
  mkdirSync(dir, { recursive: true });
  const path = join(dir, name);
  writeFileSync(path, text);
  return path;
}

type Finding = { rule: string; tier: string; file: string; line: number; excepted: boolean };
type Gap = { kind: string; message: string; line: number };

function lint(args: string[]): { code: number; findings: Finding[]; blocking: number; notes: string[] } {
  const result = run(['lint', ...args, '--json']);
  assert.equal(result.stderr, '', result.stderr);
  const out = JSON.parse(result.stdout) as { findings: Finding[]; blocking: number; notes: string[] };
  return { code: result.code, ...out };
}

function doc(text: string, extra: string[] = []): { code: number; gaps: Gap[]; notes: string[] } {
  const result = run(['doc', put('DESIGN.md', text), ...extra, '--json']);
  assert.equal(result.stderr, '', result.stderr);
  return { code: result.code, ...(JSON.parse(result.stdout) as { gaps: Gap[]; notes: string[] }) };
}

function sketch(html: string, extra: string[] = []): { code: number; gaps: Gap[] } {
  const result = run(['sketch', put('s.html', html), ...extra, '--json']);
  assert.equal(result.stderr, '', result.stderr);
  return { code: result.code, ...(JSON.parse(result.stdout) as { gaps: Gap[] }) };
}

const kinds = (gaps: Gap[]): string[] => gaps.map((g) => g.kind);
const edit = (from: string, to: string): string => {
  assert.ok(DESIGN.includes(from), `the sample has no ${JSON.stringify(from)}`);
  return DESIGN.replace(from, to);
};

describe('the rule list is shared by the script and references/lint-rules.md (REQ-9)', () => {
  const table = read(repoPath('skills', 'nexus-ui', 'references', 'lint-rules.md'))
    .split('\n')
    .map((line) => /^\| `([a-z0-9-]+)` \| (floor|reflex|finish) \|/.exec(line))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => [m[1]!, m[2]!]);

  test('the ids and tiers match, in the same order', () => {
    assert.deepEqual(table, RULES.map((rule) => [rule.id, rule.tier]));
  });

  test('ids are unique and each tier has rules', () => {
    assert.equal(new Set(RULES.map((r) => r.id)).size, RULES.length);
    for (const tier of ['floor', 'reflex', 'finish']) assert.ok(RULES.some((r) => r.tier === tier), tier);
  });

  test('the rules the spec names are there', () => {
    for (const id of ['gradient-text', 'default-indigo-primary', 'placeholder-names', 'lorem-ipsum', 'raw-color', 'identical-card-row',
      'eyebrow-labels', 'uniform-entrance-animation', 'glassmorphism', 'check-circle-marker', 'steps-not-sequence', 'font-count',
      'stock-copy-ko', 'stock-copy-en', 'stock-copy-ja']) {
      subtest(id, () => assert.notEqual(tierOf(id), null));
    }
  });

  test('every rule has a fixture that triggers it and one that does not', () => {
    for (const rule of RULES) {
      subtest(rule.id, () => {
        const files = readdirSync(join(LINT, rule.id));
        const hit = files.find((f) => f.startsWith('hit.'));
        const clean = files.find((f) => f.startsWith('clean.'));
        assert.ok(hit && clean, 'needs hit.* and clean.*');
        const hits = lint([join(LINT, rule.id, hit)]).findings.filter((f) => f.rule === rule.id);
        assert.ok(hits.length > 0, `${hit} does not trigger ${rule.id}`);
        assert.ok(hits.every((f) => f.tier === rule.tier));
        const none = lint([join(LINT, rule.id, clean)]).findings.filter((f) => f.rule === rule.id);
        assert.deepEqual(none, [], `${clean} triggers ${rule.id}`);
      });
    }
  });
});

describe('lint tiers and exceptions (REQ-9)', () => {
  const fixture = (rule: string): string => join(LINT, rule, readdirSync(join(LINT, rule)).find((f) => f.startsWith('hit.'))!);
  const designWith = (lines: string): string => put('DESIGN.md', `${DESIGN.split('## Exceptions')[0]}## Exceptions\n\n${lines}\n`);

  test('a floor finding blocks and no exception lifts it', () => {
    const plain = lint([fixture('lorem-ipsum')]);
    assert.equal(plain.code, 1);
    const design = designWith('- lorem-ipsum: the placeholder page is meant to show filler');
    const excepted = lint([fixture('lorem-ipsum'), '--design', design]);
    assert.equal(excepted.code, 1);
    assert.ok(excepted.findings.some((f) => f.rule === 'lorem-ipsum' && !f.excepted));
  });

  test('a reflex finding blocks without an exception and passes with one that has a reason', () => {
    assert.equal(lint([fixture('glassmorphism')]).code, 1);
    const design = designWith('- glassmorphism: the overlay on the photo needs the blur to stay readable');
    const result = lint([fixture('glassmorphism'), '--design', design]);
    assert.equal(result.code, 0);
    assert.equal(result.blocking, 0);
    assert.ok(result.findings.some((f) => f.rule === 'glassmorphism' && f.excepted));
  });

  test('an exception without a reason does not apply, and says so', () => {
    const design = designWith('- glassmorphism:');
    const result = lint([fixture('glassmorphism'), '--design', design]);
    assert.equal(result.code, 1);
    assert.ok(result.notes.some((n) => n.includes('glassmorphism') && n.includes('no reason')));
  });

  test('an exception covers its own rule only', () => {
    const design = designWith('- glassmorphism: the overlay on the photo needs the blur to stay readable');
    assert.equal(lint([fixture('raw-color'), '--design', design]).code, 1);
  });

  test('a finish finding never blocks', () => {
    const result = lint([fixture('emoji-icons')]);
    assert.equal(result.code, 0);
    assert.equal(result.blocking, 0);
    assert.ok(result.findings.some((f) => f.rule === 'emoji-icons' && f.tier === 'finish'));
  });

  test('the text output has a line for each finding and a summary', () => {
    const out = run(['lint', fixture('gradient-text')]);
    assert.equal(out.code, 1);
    assert.match(out.stdout, /gradient-text \[floor\]: /);
    assert.match(out.stdout, /design-check lint: 1 file, 1 floor, 0 reflex \(0 excepted\), 0 finish, 1 blocking finding\n$/);
  });
});

describe('lint reads the files it is given (REQ-9)', () => {
  test('the sample sketches and a clean page have nothing blocking, except the typefaces they differ in', () => {
    const result = lint([join(SAMPLE, 'sketch-a.html')]);
    assert.equal(result.code, 0, JSON.stringify(result.findings));
  });

  test('the typeface count is taken over all the files together', () => {
    const one = put('a.css', 'h1 { font-family: "Fraunces", serif; }\nbody { font-family: "Source Sans 3", sans-serif; }\n');
    const two = put('b.css', 'code { font-family: "Space Mono", monospace; }\n');
    const result = lint([one, two]);
    assert.ok(result.findings.some((f) => f.rule === 'font-count' && f.file.endsWith('b.css')));
    assert.deepEqual(lint([one]).findings.filter((f) => f.rule === 'font-count'), []);
  });

  test('system fonts, var() and generic families do not count as typefaces', () => {
    const css = put('f.css', 'a { font-family: system-ui, sans-serif; }\nb { font-family: var(--font-body); }\nc { font-family: Arial, serif; }\nd { font-family: "Fraunces"; }\ne { font-family: "Inter"; }\n');
    assert.deepEqual(lint([css]).findings.filter((f) => f.rule === 'font-count'), []);
  });

  test('a folder is walked, skipping node_modules and unsupported files', () => {
    const dir = join(work, 'walk');
    mkdirSync(join(dir, 'node_modules', 'pkg'), { recursive: true });
    mkdirSync(join(dir, 'src'), { recursive: true });
    writeFileSync(join(dir, 'node_modules', 'pkg', 'x.css'), 'a { color: #000; }\n');
    writeFileSync(join(dir, 'src', 'a.html'), '<p>Lorem ipsum dolor sit amet</p>\n');
    writeFileSync(join(dir, 'src', 'notes.txt'), 'lorem ipsum\n');
    const result = lint([dir]);
    assert.deepEqual(result.findings.map((f) => f.file.split(/[\\/]/).slice(-2).join('/')), ['src/a.html']);
  });

  test('a file over 1 MiB in a folder is skipped with a note', () => {
    const dir = join(work, 'big');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'big.css'), `${'a { color: #1a1d1f; }\n'.repeat(60000)}`);
    writeFileSync(join(dir, 'small.css'), 'a { color: #1a1d1f; }\n');
    const result = lint([dir]);
    assert.ok(result.notes.some((n) => n.includes('big.css') && n.startsWith('skipped')));
  });

  test('a comment is not scanned', () => {
    const html = put('c.html', '<!-- lorem ipsum -->\n<p>Real copy.</p>\n');
    assert.deepEqual(lint([html]).findings, []);
  });

  test('gradient text is read from CSS blocks and Tailwind classes', () => {
    const css = put('g.css', '.t { background: linear-gradient(90deg, red, blue); -webkit-background-clip: text; }\n');
    assert.ok(lint([css]).findings.some((f) => f.rule === 'gradient-text'));
    const tw = put('g.html', '<h1 class="bg-linear-to-r from-red-500 to-blue-500 bg-clip-text">x</h1>\n');
    assert.ok(lint([tw]).findings.some((f) => f.rule === 'gradient-text'));
    const only = put('g2.html', '<h1 class="bg-clip-text">x</h1>\n');
    assert.deepEqual(lint([only]).findings.filter((f) => f.rule === 'gradient-text'), []);
  });

  test('contrast is computed for rgb, hsl and oklch declarations too', () => {
    const css = put('c.css', '.a { color: rgb(150 150 150); background: rgb(255 255 255); }\n.b { color: oklch(0.3 0 0); background-color: oklch(0.98 0 0); }\n');
    const found = lint([css]).findings.filter((f) => f.rule === 'low-contrast-text');
    assert.equal(found.length, 1);
    assert.equal(found[0]!.line, 1);
  });

  test('the default indigo is found as a class, a hex and an oklch value', () => {
    for (const text of ['<a class="hover:bg-violet-600">x</a>', ':root { --primary: #6366F1; }', ':root { --primary: oklch(58.5% 0.233 277.117); }']) {
      const file = put(text.startsWith('<') ? 'i.html' : 'i.css', `${text}\n`);
      assert.ok(lint([file]).findings.some((f) => f.rule === 'default-indigo-primary'), text);
    }
    const teal = put('i2.css', ':root { --primary: #0f4c5c; }\n');
    assert.deepEqual(lint([teal]).findings.filter((f) => f.rule === 'default-indigo-primary'), []);
  });

  test('a token file is found by its name whichever separator the path has (Windows prints backslashes)', () => {
    const raw = '.x { color: #123456; }\n';
    for (const path of ['tokens.css', 'src/theme/tokens.css', 'src\\theme\\tokens.css', 'C:\\proj\\design-tokens.scss']) {
      subtest(path, () => assert.deepEqual(lintFiles([{ path, text: raw }]).findings.filter((f) => f.rule === 'raw-color'), []));
    }
    for (const path of ['mytokens.css', 'src\\notokens.css', 'styles.css']) {
      subtest(path, () => assert.equal(lintFiles([{ path, text: raw }]).findings.filter((f) => f.rule === 'raw-color').length, 1));
    }
  });

  test('two identical cards are not a row of three, and a token file may hold raw colors', () => {
    const two = put('two.tsx', '<div><i className="rounded border p-4 shadow">a</i><i className="rounded border p-4 shadow">b</i></div>\n');
    assert.deepEqual(lint([two]).findings.filter((f) => f.rule === 'identical-card-row'), []);
    const tokens = put('tokens.css', '.x { color: #123456; }\n');
    assert.deepEqual(lint([tokens]).findings.filter((f) => f.rule === 'raw-color'), []);
  });

  test('a type argument list in TSX is not read as a tag', () => {
    const tsx = put('t.tsx', 'const [a, setA] = useState<string>("x");\nconst b: Array<number> = [];\nexport const C = () => <p>ok</p>;\n');
    assert.deepEqual(lint([tsx]).findings, []);
  });

  test('long lines do not hang the reader', { timeout: 30000 }, () => {
    const files = [
      put('long1.html', `<div class="${'a '.repeat(100000)}">x</div>\n`),
      put('long2.tsx', `${'<'.repeat(50000)}\n`),
      put('long3.tsx', `<div ${'{'.repeat(50000)}\n`),
      put('long4.css', `${'a{'.repeat(30000)}\n`),
      put('long5.html', `<p>${'lorem '.repeat(50000)}</p>\n`),
    ];
    for (const file of files) lint([file]);
    const started = Date.now();
    run(['doc', put('long.md', `---\nname: x\n${'a: '.repeat(1)}1\n---\n${'#'.repeat(200000)}\n`)]);
    assert.ok(Date.now() - started < 5000);
  });
});

describe('doc checks a DESIGN.md (REQ-8)', () => {
  test('the sample passes, approved', () => {
    const result = doc(DESIGN, ['--require-approved']);
    assert.deepEqual(result.gaps, []);
    assert.equal(result.code, 0);
  });

  test('an unapproved file passes doc but not doc --require-approved', () => {
    const draft = edit('approved: 2026-12-16, by user\n', '');
    assert.equal(doc(draft).code, 0);
    assert.ok(doc(draft).notes.some((n) => n.includes('not approved')));
    const strict = doc(draft, ['--require-approved']);
    assert.equal(strict.code, 1);
    assert.deepEqual(kinds(strict.gaps), ['unapproved']);
  });

  test('an approval in another form is a gap', () => {
    for (const bad of ['approved: yes', 'approved: 2026-13-40, by user', 'approved: 2026-12-16']) {
      const result = doc(edit('approved: 2026-12-16, by user', bad), ['--require-approved']);
      assert.equal(result.code, 1, bad);
    }
  });

  const gaps: Array<[string, string, string, string]> = [
    ['a missing section', '## Motion\n', '## Movement\n', 'section'],
    ['a color that does not parse', 'accent: "#C8472B"', 'accent: rust', 'token'],
    ['a color with a bad hex length', 'accent: "#C8472B"', 'accent: "#C8472"', 'token'],
    ['a text and background pair below 4.5:1', 'on-primary: "#FFFFFF"', 'on-primary: "#4A7C8A"', 'contrast'],
    ['a ban without a reason', ' — why: rust red means "on sale", and one more color would dilute that.', '', 'ban-reason'],
    ['an exception without a reason', ': the tagline "Welcome to the future of reading" is the owner\'s own slogan and stays.', ': ok', 'exception-reason'],
    ['an exception with an unknown rule id', '- stock-copy-en:', '- stock-copy-english:', 'unknown-rule'],
    ['an exception for a floor rule', '- stock-copy-en:', '- lorem-ipsum:', 'floor-exception'],
    ['a broken reference', '"{colors.primary}"\n    textColor', '"{colors.nope}"\n    textColor', 'broken-ref'],
    ['a font size that is not a dimension', 'fontSize: 3.5rem', 'fontSize: big', 'token'],
    ['a font weight that is not a weight', 'fontWeight: 400', 'fontWeight: bold', 'token'],
    ['a radius that is not a dimension', 'sm: 2px', 'sm: round', 'token'],
    ['a duration that is not in ms', 'duration: 180ms', 'duration: 0.2s', 'token'],
    ['no name', 'name: Harbor Books\n', '', 'missing-name'],
    ['no primary color', '  primary: "#0F4C5C"\n', '', 'missing-primary'],
  ];
  for (const [label, from, to, kind] of gaps) {
    test(`${label} is a ${kind} gap`, () => {
      const result = doc(edit(from, to), ['--require-approved']);
      assert.equal(result.code, 1);
      assert.ok(kinds(result.gaps).includes(kind), `${kind} not in ${JSON.stringify(result.gaps)}`);
    });
  }

  test('three colors, seven colors and three typefaces are gaps', () => {
    const few = edit('  accent: "#C8472B"\n  muted: "#5E6670"\n', '');
    assert.ok(kinds(doc(few).gaps).includes('color-count'));
    const many = edit('  muted: "#5E6670"\n', '  muted: "#5E6670"\n  rule: "#999999"\n  wash: "#EEEEEE"\n');
    assert.ok(kinds(doc(many).gaps).includes('color-count'));
    const fonts = edit('    fontFamily: Source Sans 3\n    fontSize: 0.875rem', '    fontFamily: Space Mono\n    fontSize: 0.875rem');
    assert.ok(kinds(doc(fonts).gaps).includes('typeface-count'));
  });

  test('on-* and state colors are not named colors', () => {
    const more = edit('  on-primary: "#FFFFFF"\n', '  on-primary: "#FFFFFF"\n  error: "#B00020"\n  on-accent: "#FFFFFF"\n');
    assert.deepEqual(doc(more).gaps, []);
  });

  test('a duplicate section and a missing ban section are gaps', () => {
    assert.ok(kinds(doc(`${DESIGN}\n## Motion\n\nAgain.\n`).gaps).includes('section'));
    const noBans = edit(/- Don't:[^\n]*\n/.exec(DESIGN)![0], '').replace(/- Don't:[^\n]*\n/, '');
    assert.ok(kinds(doc(noBans).gaps).includes('no-bans'));
  });

  test('section aliases and a typographic apostrophe are accepted', () => {
    const aliased = DESIGN.replace('## Overview', '## Brand & Style').replace('## Layout', '## Layout & Spacing')
      .replace('## Motion', '## Motion & Micro-interaction').replace("## Do's and Don'ts", '## Do’s and Don’ts');
    assert.deepEqual(doc(aliased).gaps, []);
  });

  test('a component pair is checked through its references, and alpha pairs are skipped with a note', () => {
    const alpha = edit('textColor: "{colors.ink}"', 'textColor: "rgba(26, 29, 31, 0.5)"');
    const result = doc(alpha);
    assert.deepEqual(result.gaps, []);
    assert.ok(result.notes.some((n) => n.includes('alpha')));
  });

  test('no front matter, an unterminated block and bad YAML are front-matter gaps', () => {
    for (const text of ['# Title\n', '---\nname: x\n', '---\nname: x\ncolors: { a: b }\n---\n', '---\nname: x\nname: y\n---\n', '---\n\tname: x\n---\n']) {
      const result = doc(text);
      assert.equal(result.code, 1, text);
      assert.deepEqual(kinds(result.gaps).slice(0, 1), ['front-matter'], text);
    }
  });

  test('oklch and hsl colors count and their contrast is computed', () => {
    const swapped = edit('ink: "#1A1D1F"', 'ink: "oklch(0.2 0.01 250)"').replace('paper: "#F7F4EC"', 'paper: "hsl(40 40% 95%)"');
    assert.deepEqual(doc(swapped).gaps, []);
  });
});

describe('sketch checks one self-contained HTML file (REQ-8)', () => {
  const page = (head: string, body = '<p>Hi</p>'): string => `<!doctype html>\n<html><head><meta charset="utf-8">${TOKEN_STYLE}${head}</head><body>${body}</body></html>\n`;

  test('the three sample sketches pass', () => {
    for (const name of ['a', 'b', 'c']) {
      subtest(name, () => {
        const result = run(['sketch', join(SAMPLE, `sketch-${name}.html`)]);
        assert.equal(result.code, 0, result.stdout);
        assert.match(result.stdout, /design-check sketch: 0 gaps/);
      });
    }
  });

  test('a script tag is a gap', () => {
    const result = sketch(page('<script>1</script>'));
    assert.equal(result.code, 1);
    assert.deepEqual(kinds(result.gaps), ['script']);
  });

  test('an inline handler and a javascript: URL are script gaps', () => {
    assert.deepEqual(kinds(sketch(page('', '<button onclick="x()">a</button>')).gaps), ['script']);
    assert.deepEqual(kinds(sketch(page('', '<a href="javascript:void(0)">a</a>')).gaps), ['script']);
  });

  test('a request to another host is a gap, whichever way it is made', () => {
    const tries = [
      page('<link rel="stylesheet" href="https://cdn.example.net/a.css">'),
      page('', '<img src="https://images.example.net/a.png" alt="">'),
      page('', '<img srcset="a.png 1x, https://images.example.net/b.png 2x" alt="">'),
      page('<style>@import url("https://css.example.net/x.css");</style>'),
      page('<style>body { background: url(//cdn.example.net/x.png); }</style>'),
      page('', '<div style="background:url(https://images.example.net/x.png)"></div>'),
      page('', '<iframe src="https://example.org/"></iframe>'),
    ];
    for (const html of tries) {
      const result = sketch(html);
      assert.equal(result.code, 1, html);
      assert.ok(kinds(result.gaps).some((k) => k === 'request-host' || k === 'not-self-contained'), html);
    }
    assert.ok(sketch(tries[0]!).gaps.some((g) => g.kind === 'request-host' && g.message.includes('cdn.example.net')));
  });

  test('the font hosts are allowed, and --font-hosts replaces the list', () => {
    const fonts = page('<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces&display=swap"><link rel="preconnect" href="https://fonts.gstatic.com">');
    assert.equal(sketch(fonts).code, 0);
    const narrow = sketch(fonts, ['--font-hosts', 'api.fontshare.com']);
    assert.equal(narrow.code, 1);
    assert.ok(narrow.gaps.every((g) => g.kind === 'request-host'));
  });

  test('an empty font host list turns web fonts off: a Google Fonts link is a gap, system fonts are not', () => {
    const fonts = page('<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces"><link rel="preconnect" href="https://fonts.gstatic.com">');
    for (const none of ['none', '']) {
      const result = sketch(fonts, ['--font-hosts', none]);
      assert.equal(result.code, 1, none);
      assert.equal(result.gaps.length, 2);
      assert.ok(result.gaps.every((g) => g.kind === 'request-host' && /googleapis|gstatic/.test(g.message)));
    }
    const system = page('<style>body { font-family: var(--font-display); }</style>'); // the system font stack lives in the token block
    assert.equal(sketch(system, ['--font-hosts', 'none']).code, 0);
    assert.equal(run(['sketch', put('d.html', fonts)]).code, 0, 'the default list allows Google Fonts');
  });

  test('a file next to the sketch is a gap, a data URL and an anchor are not', () => {
    assert.deepEqual(kinds(sketch(page('<link rel="stylesheet" href="style.css">')).gaps), ['not-self-contained']);
    assert.deepEqual(kinds(sketch(page('', '<img src="./a.png" alt="">')).gaps), ['not-self-contained']);
    assert.equal(sketch(page('', '<img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt=""><a href="#top">up</a>')).code, 0);
  });

  test('markup inside a comment is read as markup, a file that is not HTML is a gap', () => {
    assert.deepEqual(kinds(sketch(page('<!-- <script>x</script> -->')).gaps), ['script']);
    assert.ok(kinds(sketch('just text\n').gaps).includes('not-html'));
  });
});

describe('a sketch keeps its tokens in one :root block and uses only variables for color, typeface and radius (REQ-1, REQ-2)', () => {
  const tokenPage = (css: string, body = '<p>Hi</p>', head = ''): string =>
    `<!doctype html>\n<html><head><meta charset="utf-8">${head}<style>\n/* look: Fraunces + Source Sans 3, teal primary, one column */\n${ROOT}\n${css}\n</style></head><body>${body}</body></html>\n`;
  const tokenGaps = (html: string): Gap[] => sketch(html).gaps.filter((g) => g.kind === 'token-block' || g.kind === 'raw-token');
  const rawKinds = (css: string, body?: string): string[] => kinds(tokenGaps(tokenPage(css, body)));

  test('a sketch with the :root block and only variables has no token gap', () => {
    const good = tokenPage('body { background: var(--color-paper); color: var(--color-ink); font-family: var(--font-text); margin: 0; padding: var(--space-md); }\nh1 { font-family: var(--font-display); }\na.button { background: var(--color-primary); color: var(--color-on-primary); border-radius: var(--radius-sm); }');
    assert.deepEqual(tokenGaps(good), []);
    assert.equal(sketch(good).code, 0);
  });

  test('no :root block is a token-block gap, also with no style element at all', () => {
    for (const html of [
      '<!doctype html><html><head><style>body { margin: 0; }</style></head><body>x</body></html>',
      '<!doctype html><html><head></head><body>x</body></html>',
    ]) {
      const result = sketch(html);
      assert.deepEqual(kinds(result.gaps), ['token-block'], html);
      assert.equal(result.code, 1);
    }
  });

  test('the block must start the first style element: a rule before it, or a block in a later style, is a token-block gap', () => {
    // a block that is not at the start is not the token block, so its own literal values are raw tokens as well
    for (const html of [
      `<!doctype html><html><head><style>body { margin: 0; }\n${ROOT}</style></head><body>x</body></html>`,
      `<!doctype html><html><head><style>body { margin: 0; }</style><style>${ROOT}</style></head><body>x</body></html>`,
      `<!doctype html><html><head><style>:root.dark { --color-primary: #000000; }\n${ROOT}</style></head><body>x</body></html>`,
    ]) {
      const found = kinds(tokenGaps(html));
      assert.equal(found.filter((kind) => kind === 'token-block').length, 1, html);
    }
    assert.deepEqual(tokenGaps(`<!doctype html><html><head><style>\n  /* look: x */\n  /* more */\n  ${ROOT}\n</style></head><body>x</body></html>`), [], 'comments and space may come first');
  });

  test('the block names a primary color and the two typefaces, and says which is missing', () => {
    const without = (name: string): Gap[] => tokenGaps(tokenPage('').replace(new RegExp(` ${name}: [^;]+;`), ''));
    for (const name of ['--color-primary', '--font-display', '--font-text']) {
      const gaps = without(name);
      assert.deepEqual(kinds(gaps), ['token-block'], name);
      assert.ok(gaps[0]!.message.includes(name), gaps[0]!.message);
    }
    const bare = tokenGaps(tokenPage('').replace(/--color-primary: [^;]+;/, '--primary: #0F4C5C;'));
    assert.deepEqual(kinds(bare), ['token-block'], 'the old names do not count');
  });

  test('a literal color outside the block is a raw-token gap: hex, rgb, hsl, oklch and a named color, in every property that takes one', () => {
    for (const css of [
      'p { color: #123456; }', 'p { color: #abc; }', 'p { background: rgb(1, 2, 3); }', 'p { background-color: hsla(10 20% 30% / .5); }',
      'p { border: 1px solid oklch(0.5 0.1 20); }', 'p { color: red; }', 'p { background: linear-gradient(white, var(--color-paper)); }',
      'p { box-shadow: 0 1px 2px rgba(0,0,0,.2); }', 'p { outline-color: Tomato; }', 'p { fill: BLACK; }', 'p { color: #FFF !important; }',
      '@media (min-width: 40rem) { p { color: #123456; } }', 'p { color: var(--color-ink, #123456); }',
      'p { --accent: #ff0000; color: var(--accent); }', 'p{color:#123456}',
    ]) {
      assert.deepEqual([css, ...rawKinds(css)], [css, 'raw-token']);
    }
  });

  test('a literal color in an inline style attribute or in a second style element is a raw-token gap', () => {
    assert.deepEqual(kinds(tokenGaps(tokenPage('', '<p style="color: #123456">x</p>'))), ['raw-token']);
    assert.deepEqual(kinds(tokenGaps(tokenPage('', '<p style="margin:0;background:RED">x</p>'))), ['raw-token']);
    assert.deepEqual(kinds(tokenGaps(tokenPage('', '<p style="color: var(--color-ink)">x</p>'))), []);
    assert.deepEqual(kinds(tokenGaps(tokenPage('', '<p>x</p><style>p { color: #123456; }</style>'))), ['raw-token']);
  });

  test('a literal font family or radius outside the block is a raw-token gap', () => {
    for (const css of [
      'p { font-family: "Inter", sans-serif; }', 'p { font-family: Georgia; }', 'p { font: 600 1rem/1.4 Arial; }', 'p { border-radius: 8px; }',
      'p { border-radius: 50%; }', 'p { border-top-left-radius: 4px; }', 'p { border-radius: var(--radius-sm) 4px; }', 'p { font-family: var(--font-text, Georgia); }',
    ]) {
      assert.deepEqual([css, ...rawKinds(css)], [css, 'raw-token']);
    }
  });

  test('variables, inherit, currentColor, transparent and 0 are not raw tokens', () => {
    for (const css of [
      'p { color: var(--color-ink); background: var( --color-paper ); border: 1px solid var(--color-ink); }', 'p { color: inherit; background: transparent; border-color: currentColor; }',
      'p { border-radius: 0; } q { border-radius: 0px; } r { border-radius: inherit; }', 'p { font-family: inherit; } q { font: 600 1rem/1.4 var(--font-text); }',
      'p { border-radius: calc(var(--radius-sm) * 2); }', 'p { margin: 0 auto; padding: 12px 20px; font-size: 3.25rem; line-height: 1.1; }',
      'p { background: url("data:image/gif;base64,R0lGODlhAQABAAAAACw=") no-repeat; }', 'p { content: "#fff red"; }', 'p { transition: color .2s, background-color .2s; animation: fade 1s; }',
      '@font-face { font-family: "Inline"; src: url("data:font/woff2;base64,AAAA"); } p { font-family: var(--font-text); }',
      'p { border: none; outline: 2px dashed var(--color-primary); text-decoration: underline; }',
    ]) {
      assert.deepEqual([css, ...rawKinds(css)], [css]);
    }
  });

  test('the literal values inside the block are the tokens themselves and are not checked', () => {
    assert.deepEqual(tokenGaps(tokenPage('p { color: var(--color-ink); }').replace('--radius-sm: 2px;', '--radius-sm: 2px; --color-accent: rgb(200 71 43); --radius-pill: 999px;')), []);
  });

  test('a custom property outside the block that holds a literal is a raw-token gap, whatever its name or value (a named color, a typeface, a radius)', () => {
    for (const css of [
      '.c { --x: red; }', '.c { --f: Inter; }', '.c { --f: "Inter", sans-serif; }', '.c { --r: 12px; }', '.c { --accent: tomato; }',
      '.c { --x: red; --f: Inter; --r: 12px; }', '.c { --x: CanvasText; }',
    ]) {
      assert.deepEqual([css, ...rawKinds(css).slice(0, 1)], [css, 'raw-token']);
    }
    // a second :root block is outside the first one, so its values are raw tokens too
    assert.deepEqual(kinds(tokenGaps(tokenPage(':root { --color-x: tomato; }'))), ['raw-token']);
    assert.deepEqual(kinds(tokenGaps(tokenPage('@media (prefers-color-scheme: dark) { :root { --color-paper: black; } }'))), ['raw-token']);
    for (const css of ['.c { --x: var(--color-ink); --y: inherit; --z: 0; --w: currentColor; --v: transparent; }']) assert.deepEqual([css, ...rawKinds(css)], [css]);
  });

  test('a system color is a named color: Canvas, CanvasText, ButtonBorder and the others are raw tokens in a color property', () => {
    for (const css of ['p { color: CanvasText; }', 'p { background: Canvas; }', 'p { border-color: ButtonBorder; }', 'p { outline: 1px solid Highlight; }', 'p { color: LinkText; }', 'p { background-color: AccentColor; }']) {
      assert.deepEqual([css, ...rawKinds(css)], [css, 'raw-token']);
    }
    assert.deepEqual(rawKinds('p { transition: background .2s, color .2s; }'), [], 'a property name in a value is not a color');
  });

  test('a literal color in a presentation attribute (fill, stroke, stop-color, flood-color, lighting-color, color, bgcolor) is a raw-token gap', () => {
    for (const body of [
      '<svg><path fill="#fff"></path></svg>', '<svg><path fill="red"></path></svg>', '<svg><path stroke="Tomato"></path></svg>', '<svg><stop stop-color="rgb(1,2,3)"></stop></svg>',
      '<svg><feFlood flood-color="#123456"></feFlood></svg>', '<svg><feDiffuseLighting lighting-color="white"></feDiffuseLighting></svg>',
      '<font color="red">x</font>', '<table><tr><td bgcolor="#eeeeee">x</td></tr></table>', '<svg><path FILL="Canvas"></path></svg>',
    ]) {
      assert.deepEqual([body, ...kinds(tokenGaps(tokenPage('', body)))], [body, 'raw-token']);
    }
  });

  test('currentColor, none, inherit, transparent, a url(#...) reference and a variable are fine in those attributes', () => {
    for (const body of [
      '<svg><path fill="currentColor" stroke="currentcolor"></path></svg>', '<svg><path fill="none" stroke="inherit"></path></svg>', '<svg><path fill="transparent"></path></svg>',
      '<svg><path fill="url(#grad)"></path></svg>', '<svg><path fill="var(--color-ink)"></path></svg>', '<svg><path fill="context-fill" stroke="context-stroke"></path></svg>',
      '<p color-scheme="x" data-fill="red">x</p>',
    ]) {
      assert.deepEqual([body, ...kinds(tokenGaps(tokenPage('', body)))], [body]);
    }
  });

  test('a raw token is reported on its own line', () => {
    const html = tokenPage('p { color: var(--color-ink); }\nq {\n  margin: 0;\n  color: #123456;\n}');
    const [gap] = tokenGaps(html);
    assert.equal(html.split('\n')[gap!.line - 1]!.trim(), 'color: #123456;');
  });

  test('every raw value is reported once per declaration, and the strict checks still run beside them', () => {
    const html = tokenPage('p { color: #123456; background: #abcdef; font-family: Georgia; }', '<a href="javascript:void(0)">x</a>');
    const found = sketch(html).gaps;
    assert.equal(found.filter((g) => g.kind === 'raw-token').length, 3);
    assert.ok(found.some((g) => g.kind === 'script'));
    assert.equal(sketch(tokenPage('', '<p>See https://evil.example/ now</p>')).gaps.some((g) => g.kind === 'request-host'), true);
  });

  test('hostile CSS is read in one pass: unclosed blocks, parentheses and strings, and a very long value', { timeout: 30000 }, () => {
    const started = Date.now();
    for (const unit of ['p{color:#fff;', 'a(', 'b"', "c'", '{', '}', ';', 'color:', 'url(', 'var(--x,', '/*', '\\']) {
      checkSketch(tokenPage(unit.repeat(Math.ceil(300000 / unit.length))), 's.html', []);
    }
    checkSketch(tokenPage(`p { color: ${'red '.repeat(100000)}; }`), 's.html', []);
    assert.ok(Date.now() - started < 10000, `${Date.now() - started} ms`);
  });
});

describe('sketch cannot be bypassed by case, entities, unusual elements or other ways to load a resource (REQ-8)', () => {
  const page = (head: string, body = '<p>Hi</p>'): string => `<!doctype html>\n<html><head><meta charset="utf-8">${TOKEN_STYLE}${head}</head><body>${body}</body></html>\n`;
  const tab = String.fromCharCode(9);
  const bypasses: Array<[string, string]> = [
    ['upper-case tag and attribute names on an image', page('', '<IMG SRC=https://evil.example/a.png>')],
    ['upper-case link', page('<LINK REL=stylesheet HREF=https://evil.example/a.css>')],
    ['upper-case script', page('<SCRIPT>1</SCRIPT>')],
    ['upper-case handler', page('', '<button ONCLICK="x()">a</button>')],
    ['svg onload', page('', '<svg onload="x()"></svg>')],
    ['meta refresh', page('<meta http-equiv=refresh content="0;url=https://evil.example/">')],
    ['meta refresh in upper case', page('<META HTTP-EQUIV="Refresh" CONTENT="0; URL=https://evil.example/">')],
    ['iframe srcdoc with a script', page('', '<iframe srcdoc="&lt;script&gt;alert(1)&lt;/script&gt;"></iframe>')],
    ['iframe srcdoc with an image', page('', '<iframe srcdoc="&lt;img src=https://evil.example/a.png&gt;"></iframe>')],
    ['iframe', page('', '<iframe src="https://evil.example/"></iframe>')],
    ['frame', page('', '<frameset><frame src="https://evil.example/"></frameset>')],
    ['iframe with a data URL', page('', '<iframe src="data:text/html,<p>x</p>"></iframe>')],
    ['embed with an svg data URL that runs a script', page('', '<embed src="data:image/svg+xml,&lt;svg onload=alert(1)&gt;">')],
    ['object with a data URL', page('', '<object data="data:text/html,x"></object>')],
    ['a link to a data page', page('', '<a href="data:text/html;base64,PHNjcmlwdD4=">x</a>')],
    ['a data stylesheet', page('<link rel="stylesheet" href="data:text/css,body{}">')],
    ['svg use of another host', page('', '<svg><use href="https://evil.example/s.svg#a"/></svg>')],
    ['svg use with xlink:href', page('', '<svg><use xlink:href="https://evil.example/s.svg#a"/></svg>')],
    ['svg feImage', page('', '<svg><filter id="f"><feImage href="https://evil.example/a.png"/></filter></svg>')],
    ['svg image', page('', '<svg><image href="https://evil.example/a.png"/></svg>')],
    ['css image-set with a string', page('<style>body { background: image-set("https://evil.example/a.png" 1x); }</style>')],
    ['css -webkit-image-set with url()', page('<style>body { background: -webkit-image-set(url(https://evil.example/a.png) 1x); }</style>')],
    ['css @import with a string', page('<style>@import "https://evil.example/a.css";</style>')],
    ['css url with an escape', page('<style>body { background: url("https:\\2f\\2f evil.example/a.png"); }</style>')],
    ['css expression', page('<style>body { width: expression(alert(1)); }</style>')],
    ['style attribute with an entity-encoded url', page('', '<div style="background:url(&quot;https://evil.example/a.png&quot;)"></div>')],
    ['a numeric entity in javascript:', page('', '<a href="jav&#x61;script:alert(1)">x</a>')],
    ['a decimal entity in javascript:', page('', '<a href="jav&#97;script:alert(1)">x</a>')],
    ['a named tab entity in javascript:', page('', '<a href="java&Tab;script:alert(1)">x</a>')],
    ['a tab character in javascript:', page('', `<a href="java${tab}script:alert(1)">x</a>`)],
    ['a newline entity in javascript:', page('', '<a href="java&NewLine;script:alert(1)">x</a>')],
    ['vbscript:', page('', '<a href="vbscript:x">x</a>')],
    ['base href', page('<base href="https://evil.example/">')],
    ['table background', page('', '<table background="https://evil.example/a.png"><tr><td>x</td></tr></table>')],
    ['link imagesrcset', page('<link rel="preload" as="image" imagesrcset="https://evil.example/a.png 1x">')],
    ['image srcset after a descriptor', page('', '<img srcset="a.png 1x, https://evil.example/b.png 2x" alt="">')],
    ['video poster', page('', '<video poster="https://evil.example/p.png"></video>')],
    ['form action', page('', '<form action="https://evil.example/"><input></form>')],
    ['button formaction', page('', '<form><button formaction="https://evil.example/">x</button></form>')],
    ['an entity in the host name', page('', '<img src="https://ev&#x69;l.example/a.png" alt="">')],
    ['a font host as the user name of another host', page('', '<img src="https://fonts.googleapis.com@evil.example/a.png" alt="">')],
    ['a protocol-relative URL', page('', '<img src="//evil.example/a.png" alt="">')],
    ['backslashes for slashes', page('', '<img src="https:\\\\evil.example/a.png" alt="">')],
    ['ftp', page('', '<img src="ftp://evil.example/a.png" alt="">')],
    // second review: ways around the structural reader
    ['a /* */ pair in the body hiding an image', page('', '<p>/*</p><img src="https://evil.example/a.png"><p>*/</p>')],
    ['a line that starts with //', page('', '// <img src="https://evil.example/a.png">')],
    ['an empty comment <!-->', page('', '<!--><img src="https://evil.example/a.png">')],
    ['a comment that ends with --!>', page('', '<!-- x --!><img src="https://evil.example/a.png">')],
    ['a slash between the tag name and an attribute', page('', '<img/src="https://evil.example/a.png">')],
    ['slashes between attributes', page('', '<link/rel=stylesheet/href=https://evil.example/a.css>')],
    ['a slash after an unquoted value', page('', '<img/src=https://evil.example/a.png/>')],
    ['markup inside an svg style', page('', '<svg><style><img src="https://evil.example/a.png"></style></svg>')],
    ['math with a table and a style', page('', '<math><mtext><table><mglyph><style><img src="https://evil.example/a.png">')],
    ['svg animate of href', page('', '<svg><a><animate attributeName="href" values="https://evil.example/x"/><text>x</text></a></svg>')],
    ['svg set of href', page('', '<svg><a><set attributeName="href" to="https://evil.example/x"/><text>x</text></a></svg>')],
    ['svg animate of xlink:href', page('', '<svg><a><animate attributeName="xlink:href" values="#a;https://evil.example/x"/></a></svg>')],
    ['svg animate of src in upper case', page('', '<svg><ANIMATE ATTRIBUTENAME="SRC" VALUES="x"/></svg>')],
    ['an unclosed url( in a style element', page('<style>body { background: url(https://evil.example/a.png')],
    ['an unclosed url( in a style attribute', page('', '<div style="background:url(https://evil.example/a.png"></div>')],
    ['a doubly encoded javascript:', page('', '<a href="&amp;#x6a;avascript:alert(1)">x</a>')],
    ['a doubly encoded address in text', page('', '<p>&amp;#x68;ttps://evil.example/a.png</p>')],
    ['an address in plain text', page('', '<p>see https://evil.example/ now</p>')],
    ['an address in a comment', page('', '<!-- https://evil.example/a.png -->')],
    ['a protocol-relative address in text', page('', '<p>//evil.example/a.png</p>')],
    ['a backslash address in text', page('', '<p>\\\\evil.example/a.png</p>')],
    ['a tab inside the scheme in text', page('', `<p>ht${tab}tps://evil.example/a.png</p>`)],
    ['a css escape in text', page('', '<p>https:\\2f\\2f evil.example/a.png</p>')],
    ['javascript: in text', page('', '<p>javascript:alert(1)</p>')],
    ['javascript: with a tab in a comment', page('', `<!-- java${tab}script:alert(1) -->`)],
    // security review of 1.4.0
    ['an image right after a letter', page('', '<p>a<img src=x onerror=alert(1)></p>')],
    ['an image right after a dollar sign', page('', '<p>$<img src=x onerror=alert(1)></p>')],
    ['an image right after an underscore and a digit', page('', '<p>_1<img src="https://evil.example/a.png"></p>')],
    ['a script right after a letter', page('', '<p>a<script>fetch("//ev"+"il.example")</script></p>')],
    ['markup after sixty thousand unfinished tags', page('', `${'<a '.repeat(60000)}<img src=x onerror=alert(1)>`)],
    ['javascript: with a zero-filled hexadecimal reference for the colon', page('', '<a href="javascript&#x000000000003a;alert(1)">x</a>')],
    ['javascript: with a zero-filled decimal reference for the colon', page('', '<a href="javascript&#0000000058;alert(1)">x</a>')],
    ['zero-filled references for the slashes of an address', page('', '<img src="https:&#0000000047;&#x000000002f;evil.example/a.png" alt="">')],
    ['an address with zero-filled references in text', page('', '<p>https&#x00000003a;&#00047;&#x0002f;evil.example/</p>')],
    // second security review: strict reading is HTML, not JSX
    ['a brace as an attribute name and a quoted greater-than sign', page('', '<img {x alt="a>b" onerror=alert(1) src=x>')],
    ['a backtick that is not a quote and a quoted greater-than sign', page('', '<img alt="x>y" title=`z onerror=alert(1) src=x`>')],
    ['several quoted greater-than signs', page('', '<img alt="a>b>c>d" title=\'e>f\' onerror=alert(1)>')],
    ['a handler after a backtick value', page('', '<img title=`a onerror=alert(1)>')],
    ['a handler after a brace', page('', '<div {a onclick=alert(1)>x</div>')],
    ['an unquoted value that holds quotes', page('', '<img alt=a"b onerror=alert(1)>')],
    ['a banned element after a brace attribute', page('', '<a {x><iframe src="https://evil.example/"></iframe></a>')],
    ['a script right after a brace', page('', '{<script>fetch("//x")</script>')],
    ['an address on a host that only starts like a font host', page('', '<img src="https://fonts.googleapis.com.evil.example/a.png" alt="">')],
  ];
  for (const [label, html] of bypasses) {
    test(`${label} is a gap`, () => {
      const result = sketch(html);
      assert.equal(result.code, 1, JSON.stringify(result.gaps));
      assert.ok(result.gaps.length > 0);
    });
  }

  test('a link to another site is a gap too: a sketch uses no real external address', () => {
    const result = sketch(page('', '<a href="https://example.org/">out</a>'));
    assert.equal(result.code, 1);
    assert.deepEqual(kinds(result.gaps), ['request-host']);
    assert.ok(result.gaps[0]!.message.includes('example.org'));
  });

  test('an address or a script URL that shows only once control characters are removed is found', () => {
    const control = String.fromCharCode(1);
    const hidden = [
      `<p>https://ev${control}il.example/a.png</p>`,
      `<p>//ev${control}il.example/a.png</p>`,
      `<img src="https://ev${control}il.example/a.png" alt="">`,
      `<p>java${control}script:alert(1)</p>`,
    ];
    for (const html of hidden) {
      const result = sketch(page('', html));
      assert.equal(result.code, 1, html);
    }
    assert.ok(sketch(page('', hidden[0]!)).gaps.some((g) => g.kind === 'request-host' && g.message.includes('evil.example')));
    assert.ok(sketch(page('', hidden[3]!)).gaps.some((g) => g.kind === 'script'));
    assert.equal(sketch(page('', `<p>plain ${control}control character</p>`)).code, 0);
  });

  test('a tag is a tag wherever it starts: after a letter, a digit, an underscore or a dollar sign', () => {
    for (const before of ['a', 'Z', '7', '_', '$']) {
      const result = sketch(page('', `<p>x${before}<img src="https://evil.example/a.png"></p>`));
      assert.equal(result.code, 1, before);
      assert.ok(result.gaps.some((g) => g.kind === 'request-host' && g.message.includes('<img src>')), before);
    }
    assert.deepEqual(kinds(sketch(page('', '<p>a<button onclick="x()">b</button></p>')).gaps), ['script']);
  });

  test('numeric references are read at any length, and nonsense becomes the replacement character', () => {
    assert.equal(decodeEntities('&#x000000000003a;'), ':');
    assert.equal(decodeEntities('&#0000000058;'), ':');
    assert.equal(decodeEntities('&#x0002f;&#00047'), '//');
    assert.equal(decodeEntities('&#X3A;'), ':');
    assert.equal(decodeEntities('&#0;'), '\ufffd');
    assert.equal(decodeEntities('&#x0;'), '\ufffd');
    assert.equal(decodeEntities('&#x110000;'), '\ufffd');
    assert.equal(decodeEntities('&#xD800;'), '\ufffd');
    assert.equal(decodeEntities('&#57343;'), '\ufffd');
    assert.equal(decodeEntities(`&#${'9'.repeat(400)};`), '\ufffd');
    assert.equal(decodeEntities(`&#x${'f'.repeat(300)};`), '\ufffd');
    assert.equal(decodeEntities('&#x1F600;'), '\u{1F600}');
    assert.equal(decodeEntities('&amp;#x3a;'), '&#x3a;', 'one pass decodes one layer');
    assert.equal(decodeEntities('&#x;&#;&#xg;'), '&#x;&#;&#xg;');
  });

  test('a text that tangles the tag reader is a gap of its own, and the rest is still read as text', () => {
    // sixty thousand tags that never end: every read fails after looking at all the rest, so the budget runs out.
    // Nothing after such a tag could run in a browser (no `>` ever comes), so the payloads have none either.
    const raw = (body: string): string => `<!doctype html><html><body>${'<a '.repeat(60000)}${body}`;
    const cases: Array<[string, string]> = [
      ['<script', 'script'],
      ['<iframe src=x', 'forbidden-element'],
      ['<embed src=x', 'forbidden-element'],
      ['<object data=x', 'forbidden-element'],
      ['<base href=x', 'forbidden-element'],
      ['<meta http-equiv=refresh content=0', 'forbidden-element'],
      ['<img src=x onerror=alert(1)', 'script'],
      ['<IMG SRC=x ONERROR=alert(1)', 'script'],
      ['&lt;script&gt;', 'script'],
      ['&amp;lt;iframe', 'forbidden-element'],
    ];
    for (const [body, kind] of cases) {
      subtest(body, () => {
        const result = run(['sketch', put('t.html', raw(body)), '--json']);
        const gaps = (JSON.parse(result.stdout) as { gaps: Gap[] }).gaps;
        assert.equal(result.code, 1);
        assert.ok(kinds(gaps).includes('not-readable'), JSON.stringify(kinds(gaps)));
        assert.ok(kinds(gaps).includes(kind), JSON.stringify(kinds(gaps)));
      });
    }
    assert.equal(run(['sketch', put('t2.html', raw(''))]).code, 1, 'unreadable text alone is not allowed');
  });

  test('a long run of unfinished-looking tags that does end is one tag, read cheaply, and its handlers still count', () => {
    const run = '<a '.repeat(60000);
    assert.equal(sketch(page('', `${run}>x`)).code, 0, 'an odd tag with odd attribute names is not itself a gap');
    for (const payload of ['onclick=alert(1)', '<script>x</script>', '<iframe src=x>', 'ONMOUSEOVER = x()']) {
      const result = sketch(page('', `${run}${payload}>`));
      assert.equal(result.code, 1, payload);
    }
  });

  test('a normal page and a large one are read in full, so nothing is called unreadable', () => {
    const body = '<section class="a"><h2>Title</h2><p>Text with <b>bold</b>, <i>italic</i> and 1 &lt; 2.</p></section>\n'.repeat(15000);
    const result = sketch(page('', body));
    assert.deepEqual(result.gaps, []);
    assert.equal(sketch(page('', '<p>a &lt;b and x < y and 3<4 and a<=b</p>')).code, 0);
  });

  test('the second reading finds a banned element or a handler anywhere in the decoded text', () => {
    const raw = (body: string): string => `<!doctype html><html><body>${'<a '.repeat(60000)}${body}`;
    for (const body of ['<frame src=x', '<portal src=x', '<applet code=x', '<frameset', '<div onclick = "x()"', '<div onclick=x()', '<svg/onload=x()']) {
      assert.equal(run(['sketch', put('r.html', raw(body))]).code, 1, body);
    }
    for (const body of ['<img alt="x>y" onerror=alert(1)', "<img alt='x>y>z' ONERROR = alert(1)", '<img {x alt="a>b" onerror=alert(1)']) {
      const result = run(['sketch', put('q.html', raw(body)), '--json']);
      assert.ok(kinds((JSON.parse(result.stdout) as { gaps: Gap[] }).gaps).includes('script'), `a handler after a quoted greater-than sign: ${body}`);
    }
    assert.equal(sketch(page('', `${'<p>x</p>'.repeat(100)}<p>1 < 2 and onion = tasty, base camp, objective, scripture, framework</p>`)).code, 0, 'words that only start like banned names are fine');
  });

  test('the strict reader follows the HTML rules for attributes, not JSX or template strings', () => {
    const first = sketch(page('', '<img {x alt="a>b" onerror=alert(1) src=x>')).gaps;
    assert.ok(first.some((g) => g.kind === 'script' && g.message.includes('inline onerror handler')), JSON.stringify(first));
    const second = sketch(page('', '<img alt="x>y" title=`z onerror=alert(1) src=x`>')).gaps;
    assert.ok(second.some((g) => g.kind === 'script' && g.message.includes('inline onerror handler')), JSON.stringify(second));
    const tags = scanTags('<img {x alt="a>b" onerror=alert(1) src=x>', true);
    assert.deepEqual(tags[0]!.attrs.map((a) => a.name), ['{x', 'alt', 'onerror', 'src']);
    assert.equal(tags[0]!.attrs[1]!.value, '"a>b"');
    const tick = scanTags('<img title=`a b` data-x=1>', true)[0]!;
    assert.deepEqual(tick.attrs.map((a) => a.name), ['title', 'b`', 'data-x']);
    assert.deepEqual(scanTags('<a/b/d>', true)[0]!.attrs.map((a) => a.name), ['b', 'd']);
    assert.deepEqual(scanTags('<a/b=c/d>', true)[0]!.attrs, [{ name: 'b', value: 'c/d' }]);
    assert.deepEqual(scanTags('<a b = "c" d>', true)[0]!.attrs.map((a) => a.name), ['b', 'd']);
    // a TSX file keeps its reading: braces hold expressions
    const jsx = scanTags('<div onClick={() => a > b} className="x">', false)[0]!;
    assert.deepEqual(jsx.attrs.map((a) => a.name), ['onClick', 'className']);
  });

  test('a handler is found whatever the quotes hide, by the structural and by the second reading', () => {
    const tangle = '<a '.repeat(60000);
    const payloads = [
      '<img {x alt="a>b" onerror=alert(1) src=x>',
      '<img alt="x>y" title=`z onerror=alert(1) src=x`>',
      '<img alt="a>b>c>d>e" onerror=alert(1)>',
      "<img alt='a>b' ONERROR=alert(1)>",
      '<img title=`a onerror=alert(1)>',
      '<div {a onclick = alert(1)>',
      '<svg/onload=alert(1)>',
      '<p>&amp;lt;img onerror=alert(1)&amp;gt;</p>',
    ];
    for (const payload of payloads) {
      subtest(payload, () => {
        assert.equal(sketch(page('', payload)).code, 1, 'alone');
        const result = sketch(page('', `${tangle}${payload}`));
        assert.equal(result.code, 1, 'after a run of odd tags');
        assert.ok(kinds(result.gaps).includes('script'), JSON.stringify(kinds(result.gaps)));
      });
    }
    // the words after a quoted greater-than sign are the tag's own, and words in text are text
    assert.equal(sketch(page('', '<p title="a>b onerror=x" class="c">text onerror=1 and 1 > 0</p>')).code, 0);
    assert.equal(sketch(page('', "<p title='a>b' data-a=`b onload=x`>x</p>")).code, 1, 'a backtick is not a quote, so onload is an attribute');
  });

  test('what the extra reading finds is named', () => {
    const find = (html: string): Gap[] => sketch(html).gaps;
    assert.ok(find(page('', '<svg><style>a{}</style></svg>')).some((g) => g.kind === 'foreign-content'));
    assert.ok(find(page('', '<math><mi>x</mi></math>')).some((g) => g.kind === 'foreign-content'));
    assert.ok(find(page('', '<svg><a><animate attributeName="href" values="#a"/></a></svg>')).some((g) => g.kind === 'svg-animation'));
    assert.ok(find(page('', '<p>see https://evil.example/ now</p>')).some((g) => g.kind === 'request-host' && g.message.includes('evil.example')));
    assert.ok(find(page('', '<p>javascript:alert(1)</p>')).some((g) => g.kind === 'script'));
    assert.deepEqual(find(page('', '<p>/*</p><img src="https://evil.example/a.png"><p>*/</p>')).map((g) => g.kind), ['request-host']);
  });

  test('inline images are fine in img and source and in CSS, and nowhere else', () => {
    const png = 'data:image/png;base64,iVBORw0KGgo=';
    for (const html of [page('', `<img src="${png}" alt="">`), page('', `<picture><source srcset="${png}"><img src="${png}" alt=""></picture>`),
      page(`<style>.a { background: url(${png}); }</style>`)]) assert.equal(sketch(html).code, 0, html);
    for (const html of [page('', `<video poster="${png}"></video>`), page('', `<link rel="icon" href="${png}">`), page('', `<svg><image href="${png}"/></svg>`),
      page('', `<table background="${png}"><tr><td>x</td></tr></table>`), page('', `<input type="image" src="${png}">`)]) {
      const result = sketch(html);
      assert.equal(result.code, 1, html);
      assert.ok(result.gaps.some((g) => g.kind === 'data-url' || g.kind === 'foreign-content'), html);
    }
  });

  test('the gap kinds say what was found', () => {
    const kindsOf = (html: string): string[] => kinds(sketch(html).gaps);
    assert.deepEqual(kindsOf(page('', '<IMG SRC=https://evil.example/a.png>')), ['request-host']);
    assert.ok(kindsOf(page('', '<iframe srcdoc="x"></iframe>')).includes('forbidden-attribute'));
    assert.ok(kindsOf(page('', '<iframe src="https://evil.example/"></iframe>')).includes('forbidden-element'));
    assert.ok(kindsOf(page('<meta http-equiv=refresh content="0;url=#">')).includes('redirect'));
    assert.ok(kindsOf(page('', '<a href="jav&#x61;script:1">x</a>')).includes('script'));
    assert.ok(kindsOf(page('', '<form action="#"></form>')).includes('form-action'));
    assert.ok(kindsOf(page('<link rel="stylesheet" href="data:text/css,a{}">')).includes('data-url'));
  });

  test('what a sketch may do still passes: fonts in any letter case, inline images and fonts, anchors, same-page references', () => {
    const fine = [
      page('<LINK REL=stylesheet HREF="https://fonts.googleapis.com/css2?family=Fraunces">'),
      page('', '<img src="data:image/png;base64,iVBORw0KGgo=" alt="">'),
      page('', '<img srcset="data:image/gif;base64,R0lGODlhAQABAAAAACw= 1x" alt="">'),
      page('<style>@font-face { font-family: X; src: url(data:font/woff2;base64,d09GMg==); } body { background: url(data:image/svg+xml,%3Csvg%3E%3C/svg%3E); }</style>'),
      page('', '<a href="#top">up</a><a href="mailto:a@example.org">mail</a>'),
      page('', '<svg><use href="#shape"/></svg><svg><defs><linearGradient id="g"/></defs><rect fill="url(#g)"/></svg>'),
      page('<style>body { background: linear-gradient(var(--color-paper), var(--color-ink)); font-family: var(--font-text); }</style>'),
      page('<meta http-equiv="content-type" content="text/html; charset=utf-8">'),
    ];
    fine.push(
      page('', '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/><use xlink:href="#a"/><animate attributeName="opacity" values="0;1" dur="1s"/></svg>'),
      page('<style>/* the look */ body { margin: 0; }</style>', '<p>Fonts come from https://fonts.googleapis.com in this sketch.</p><p>1/2 and 3//4 are fractions, path/to//file too.</p>'),
      page('', '<!-- a note to myself --><p>Plain copy, no address.</p>'),
    );
    for (const html of fine) assert.equal(sketch(html).code, 0, html);
  });
});

describe('the readers stay linear on hostile input and report what they cannot read (REQ-8)', () => {
  const timed = (file: string, limitMs = 6000): void => {
    const started = Date.now();
    const result = run(['lint', file]);
    assert.ok(result.code === 0 || result.code === 1, result.stderr);
    assert.ok(Date.now() - started < limitMs, `${file} took ${Date.now() - started} ms`);
  };

  test('a stylesheet of open braces is read in time proportional to its length', { timeout: 30000 }, () => {
    const text = `x{${'a'.repeat(200000)}`;
    cssWork.steps = 0;
    cssBlocks(text, 1);
    assert.ok(cssWork.steps <= text.length * 4, `${cssWork.steps} steps for ${text.length} characters`);
    timed(put('brace.css', text));
    const many = `${'a{'.repeat(100000)}`;
    cssWork.steps = 0;
    cssBlocks(many, 1);
    assert.ok(cssWork.steps <= many.length * 4, `${cssWork.steps} steps for ${many.length} characters`);
  });

  test('the tag reader spends a number of characters in proportion to the text, however many tags never end', () => {
    for (const unit of ['<a ', '<div class="', '<div {', '<p style="', '<a {"', "<a {'"]) {
      const text = unit.repeat(Math.ceil(200000 / unit.length));
      scanWork.steps = 0;
      scanTags(text);
      assert.ok(scanWork.steps <= text.length * 2 + 20000 + 20000, `${unit}: ${scanWork.steps} for ${text.length}`);
    }
    const page = '<div class="a"><p>text</p></div>\n'.repeat(5000);
    scanWork.steps = 0;
    assert.equal(scanTags(page).length, 20000, 'a normal page is read in full');
    assert.ok(scanWork.steps <= page.length);
  });

  test('unclosed style elements are read to the end once, not once for each', () => {
    for (const unit of ['<style>', '<svg><style>', '<math><style>', '<style type="text/css">', '<STYLE>url(']) {
      const text = `<!doctype html>${unit.repeat(Math.ceil(400000 / unit.length))}`;
      sketchWork.cssCalls = 0;
      sketchWork.steps = 0;
      const started = Date.now();
      checkSketch(text, 's.html', []);
      assert.ok(sketchWork.cssCalls <= 1, `${unit}: the css reader ran ${sketchWork.cssCalls} times`);
      assert.ok(sketchWork.steps <= text.length * 3, `${unit}: ${sketchWork.steps} steps`);
      assert.ok(Date.now() - started < 6000, `${unit} took ${Date.now() - started} ms`);
    }
    // the largest file a sketch may be: unclosed elements must not make the tag reader search to the end again each time
    for (const unit of ['<style>', '<svg><style>', '<script>']) {
      const big = `<!doctype html>${unit.repeat(Math.ceil((2 * 1024 * 1024) / unit.length))}`;
      const started = Date.now();
      checkSketch(big, 's.html', []);
      assert.ok(Date.now() - started < 4000, `${unit} at 2 MiB took ${Date.now() - started} ms`);
    }
    // closed ones are still read one by one, each over its own body only
    const closed = `<!doctype html>${'<style>a{}</style>'.repeat(2000)}`;
    sketchWork.cssCalls = 0;
    checkSketch(closed, 's.html', []);
    assert.equal(sketchWork.cssCalls, 2000);
  });

  test('the sketch checker reads url(), image-set() and @import in work proportional to the text', () => {
    for (const unit of ['url(', 'image-set(', '@import ', 'url(a)', 'image-set("a" 1x)', '//', '\\\\', 'a', '&amp;', '&amp;#x', '\\2f ', 'https://', 'ht\ttps:/']) {
      const text = `<!doctype html><style>${unit.repeat(Math.ceil(200000 / unit.length))}</style>`;
      sketchWork.steps = 0;
      const started = Date.now();
      checkSketch(text, 's.html', []);
      assert.ok(sketchWork.steps <= text.length * 3, `${unit}: ${sketchWork.steps} steps for ${text.length} characters`);
      assert.ok(Date.now() - started < 6000, `${unit} took ${Date.now() - started} ms`);
    }
  });

  test('markup built to make a scanner restart is read in bounded time', { timeout: 60000 }, () => {
    timed(put('a.html', '<a '.repeat(60000)));
    timed(put('b.html', '<div class="'.repeat(15000)));
    timed(put('c.tsx', '<div {'.repeat(30000)));
    timed(put('d.html', `<style>${'x{'.repeat(60000)}`));
    timed(put('e.html', '<p style="'.repeat(15000)));
    timed(put('f.html', `<img srcset="${'a '.repeat(80000)}">`));
    timed(put('g.html', '<!--'.repeat(60000)));
    timed(put('h.css', '/*'.repeat(60000)));
    timed(put('i.html', '<style>'.repeat(40000)));
    timed(put('k.tsx', '<div>'.repeat(100000)));
    timed(put('l.html', '<li><CheckCircle/>'.repeat(30000)));
    timed(put('j.html', 'url('.repeat(60000)));
  });

  test('a sketch with hostile input is read in bounded time too', { timeout: 30000 }, () => {
    const started = Date.now();
    for (const text of ['<a '.repeat(60000), 'url('.repeat(40000), '&#x'.repeat(50000), `<a href="${'&amp;'.repeat(50000)}">`]) {
      run(['sketch', put('h.html', `<!doctype html>${text}`)]);
    }
    assert.ok(Date.now() - started < 10000);
  });

  test('lint says when it could not read a file to the end, and still exits by its findings', () => {
    const tangled = put('tangled.html', `${'<a '.repeat(60000)}<p class="bg-clip-text bg-gradient-to-r">x</p>\n`);
    const text = run(['lint', tangled]);
    assert.equal(text.code, 0, text.stdout);
    assert.match(text.stdout, /note: .*tangled\.html: not read to the end/);
    const json = JSON.parse(run(['lint', tangled, '--json']).stdout) as { notes: string[]; blocking: number };
    assert.ok(json.notes.some((n) => n.includes('not read to the end')));
    assert.equal(json.blocking, 0);
    const withFinding = put('tangled2.html', `<p>Lorem ipsum dolor sit amet</p>\n${'<a '.repeat(60000)}`);
    const both = run(['lint', withFinding]);
    assert.equal(both.code, 1, 'a finding before the unread part still blocks');
    assert.match(both.stdout, /not read to the end/);
    const clean = put('fine.html', '<p>Plain copy.</p>\n');
    assert.doesNotMatch(run(['lint', clean]).stdout, /not read to the end/);
    assert.deepEqual((JSON.parse(run(['lint', clean, '--json']).stdout) as { notes: string[] }).notes, []);
  });

  test('a folder that cannot be read is bad input, not a crash', { skip: windowsSkip('posix-feature', 'it makes a folder unreadable with file mode bits (chmod 000)') }, () => {
    const dir = join(work, 'locked');
    mkdirSync(join(dir, 'secret'), { recursive: true });
    writeFileSync(join(dir, 'a.css'), 'a { color: #1a1d1f; }\n');
    chmodSync(join(dir, 'secret'), 0o000);
    try {
      if (process.getuid?.() === 0) return;
      const result = run(['lint', dir]);
      assert.equal(result.code, 2);
      assert.equal(result.stdout, '');
      assert.match(result.stderr, /secret/);
    } finally {
      chmodSync(join(dir, 'secret'), 0o755);
    }
  });
});

describe('colors in edge cases and the contrast boundary (REQ-8, REQ-9)', () => {
  test('hsl() with unitless saturation and lightness reads them as percentages', () => {
    const plain = parseColor('hsl(210 50 40)')!;
    const percent = parseColor('hsl(210 50% 40%)')!;
    for (const key of ['r', 'g', 'b'] as const) assert.ok(Math.abs(plain[key] - percent[key]) < 0.001, key);
    const legacy = parseColor('hsla(210, 50, 40, 0.5)')!;
    assert.equal(legacy.a, 0.5);
    assert.ok(Math.abs(legacy.r - percent.r) < 0.001);
    assert.equal(parseColor('hsl(0 100 50)')!.r, 255);
    assert.equal(parseColor('hsl(210deg 50% 40%)')!.b.toFixed(1), percent.b.toFixed(1));
    assert.ok(Math.abs(parseColor('hsl(0.5turn 50% 40%)')!.r - parseColor('hsl(180 50% 40%)')!.r) < 0.001);
  });

  test('the minimum is 4.5 and a ratio of 4.499 reads as 4.49, so it cannot pass', () => {
    assert.equal(MIN_TEXT_CONTRAST, 4.5);
    assert.equal(ratioText(4.5), '4.50');
    assert.equal(ratioText(4.499), '4.49');
    assert.equal(ratioText(4.5049), '4.50');
  });

  test('a pair just below 4.5:1 is a gap and one just above passes, in doc and in lint', () => {
    const below = contrastRatio(parseColor('#777777')!, parseColor('#ffffff')!);
    const above = contrastRatio(parseColor('#767676')!, parseColor('#ffffff')!);
    assert.ok(below < 4.5 && above >= 4.5 && above < 4.6, `${below} ${above}`);
    const docWith = (on: string): string => DESIGN.replace('on-primary: "#FFFFFF"', `on-primary: "${on}"`).replace('primary: "#0F4C5C"', 'primary: "#FFFFFF"');
    assert.ok(kinds(doc(docWith('#777777')).gaps).includes('contrast'));
    assert.ok(!kinds(doc(docWith('#767676')).gaps).includes('contrast'));
    const css = (fg: string): string => put('b.css', `.a { color: ${fg}; background-color: #ffffff; }\n`);
    assert.ok(lint([css('#777777')]).findings.some((f) => f.rule === 'low-contrast-text'));
    assert.deepEqual(lint([css('#767676')]).findings.filter((f) => f.rule === 'low-contrast-text'), []);
  });

  test('the message of a gap shows the ratio rounded down', () => {
    const doc1 = doc(DESIGN.replace('on-primary: "#FFFFFF"', 'on-primary: "#4A7C8A"'));
    assert.match(doc1.gaps.find((g) => g.kind === 'contrast')!.message, /contrast \d\.\d\d:1 is below 4\.5:1/);
  });
});

describe('the checks cannot be weakened without a test failing (mutations the review found)', () => {
  const rgb = (text: string): number[] => {
    const c = parseColor(text)!;
    return [c.r, c.g, c.b].map((v) => Math.round(v));
  };
  const page = (head: string, body = '<p>Hi</p>'): string => `<!doctype html>\n<html><head><meta charset="utf-8">${TOKEN_STYLE}${head}</head><body>${body}</body></html>\n`;
  const lintText = (name: string, text: string): string[] => lint([put(name, text)]).findings.map((f) => f.rule);

  test('hsl() gives the right channels, in the right order, for percent and bare numbers', () => {
    assert.deepEqual(rgb('hsl(0 100% 50%)'), [255, 0, 0]);
    assert.deepEqual(rgb('hsl(120 100% 50%)'), [0, 255, 0]);
    assert.deepEqual(rgb('hsl(240 100% 50%)'), [0, 0, 255]);
    assert.deepEqual(rgb('hsl(210 50% 40%)'), [51, 102, 153]);
    assert.deepEqual(rgb('hsl(210 50 40)'), [51, 102, 153]);
    assert.deepEqual(rgb('hsl(220 40 20)'), [31, 44, 71]);
    assert.deepEqual(rgb('hsl(220, 40%, 20%)'), [31, 44, 71]);
    assert.notDeepEqual(rgb('hsl(220 40 20)'), [255, 255, 255]);
  });

  test('the luminance weights are the WCAG ones, red, green and blue in that order', () => {
    const luminance = (text: string): number => contrastRatio(parseColor(text)!, parseColor('#000000')!) * 0.05 - 0.05;
    assert.ok(Math.abs(luminance('#ff0000') - 0.2126) < 0.0005);
    assert.ok(Math.abs(luminance('#00ff00') - 0.7152) < 0.0005);
    assert.ok(Math.abs(luminance('#0000ff') - 0.0722) < 0.0005);
    assert.equal(ratioText(contrastRatio(parseColor('#ff0000')!, parseColor('#ffffff')!)), '3.99');
    assert.equal(ratioText(contrastRatio(parseColor('#0000ff')!, parseColor('#ffffff')!)), '8.59');
  });

  test('the doc check and the lint both fail below 4.5:1 and a pair near 3:1 is a gap in each', () => {
    const near3 = '#949494';
    assert.ok(contrastRatio(parseColor(near3)!, parseColor('#ffffff')!) > 2.9 && contrastRatio(parseColor(near3)!, parseColor('#ffffff')!) < 3.1);
    const docWith = DESIGN.replace('on-primary: "#FFFFFF"', `on-primary: "${near3}"`).replace('primary: "#0F4C5C"', 'primary: "#FFFFFF"');
    assert.ok(kinds(doc(docWith).gaps).includes('contrast'));
    assert.ok(lintText('c.css', `.a { color: ${near3}; background: #ffffff; }\n`).includes('low-contrast-text'));
  });

  test('a color or a background with an alpha is skipped, not read as opaque', () => {
    const contrast = (name: string, text: string): string[] => lintText(name, text).filter((rule) => rule === 'low-contrast-text');
    assert.deepEqual(contrast('a1.css', '.a { color: rgba(255, 255, 255, 0.5); background-color: #ffffff; }\n'), []);
    assert.deepEqual(contrast('a2.css', '.a { color: #ffffff; background-color: rgb(255 255 255 / 40%); }\n'), []);
    assert.deepEqual(contrast('a3.css', '.a { color: #ffffff; background: hsl(0 0% 100% / 0.3); }\n'), []);
    assert.deepEqual(contrast('a4.css', '.a { color: #ffffff; background: #fffffe; }\n'), ['low-contrast-text'], 'the same pair without alpha is a finding');
  });

  test('a srcset is read candidate by candidate, so the second URL is checked on its own', () => {
    const second = sketch(page('', '<img srcset="https://fonts.gstatic.com/a.png 1x, https://evil.example/b.png 2x" alt="">'));
    assert.equal(second.code, 1);
    assert.ok(second.gaps.some((g) => g.kind === 'request-host' && g.message.includes('<img srcset> requests evil.example')), JSON.stringify(second.gaps));
    const ok = sketch(page('', '<img srcset="https://fonts.gstatic.com/a.png 1x, https://fonts.gstatic.com/b.png 2x" alt="">'));
    assert.equal(ok.code, 0);
    const wide = sketch(page('<link rel="preload" as="image" imagesrcset="a-480.png 480w,https://evil.example/b.png 800w">'));
    assert.ok(wide.gaps.some((g) => g.message.includes('evil.example')));
  });

  test('on* handlers and javascript: are found in any letter case', () => {
    for (const html of ['<button OnClick="x()">a</button>', '<body ONLOAD="x()"></body>', '<a href="JaVaScRiPt:alert(1)">x</a>', '<a href="VBSCRIPT:x">x</a>',
      '<form><button FORMACTION="#">x</button></form>', '<img src="DATA:text/html,x" alt="">']) {
      subtest(html, () => assert.equal(sketch(page('', html)).code, 1));
    }
  });

  test('each way of finding a script or data URL is checked in any letter case, with its own message', () => {
    const find = (html: string): Gap[] => sketch(page('', html)).gaps;
    assert.ok(find('<a href="JaVaScRiPt:alert(1)">x</a>').some((g) => g.kind === 'script' && g.message.includes('holds a script URL')));
    assert.ok(find('<a href="VBSCRIPT:x">x</a>').some((g) => g.kind === 'script' && g.message.includes('holds a script URL')));
    const css = sketch(page('<style>body { background: url(JaVaScRiPt:alert(1)); }</style>')).gaps;
    assert.ok(css.some((g) => g.kind === 'script' && g.message.includes('is a script URL')), JSON.stringify(css));
    assert.ok(find('<img src="DATA:text/html,x" alt="">').some((g) => g.kind === 'data-url'));
    assert.ok(find('<img src="Data:Image/PNG;base64,iVBORw0KGgo=" alt="">').length === 0, 'an inline image in any letter case is fine');
  });

  test('the eyebrow rule needs the labels above at least half of the headings', () => {
    const eyebrow = (n: number): string => `<p className="text-xs uppercase tracking-widest">Label</p>\n<h2>Title ${n}</h2>\n`;
    const plainHeading = (n: number): string => `<h2>Plain ${n}</h2>\n`;
    const three = [1, 2, 3].map(eyebrow).join('');
    assert.ok(lintText('e1.tsx', `export const A = () => <main>\n${three}</main>;\n`).includes('eyebrow-labels'));
    const diluted = `${three}${[1, 2, 3, 4, 5].map(plainHeading).join('')}`;
    assert.ok(!lintText('e2.tsx', `export const A = () => <main>\n${diluted}</main>;\n`).includes('eyebrow-labels'));
    const two = [1, 2].map(eyebrow).join('');
    assert.ok(!lintText('e3.tsx', `export const A = () => <main>\n${two}</main>;\n`).includes('eyebrow-labels'));
  });

  test('the entrance animation rule needs four of the same, not two or three', () => {
    const sections = (n: number): string => Array.from({ length: n }, (_, i) => `<section className="animate-fade-in-up"><h2>Part ${i}</h2></section>`).join('\n');
    for (const n of [1, 2, 3]) assert.ok(!lintText(`u${n}.tsx`, `export const A = () => <main>\n${sections(n)}\n</main>;\n`).includes('uniform-entrance-animation'), String(n));
    assert.ok(lintText('u4.tsx', `export const A = () => <main>\n${sections(4)}\n</main>;\n`).includes('uniform-entrance-animation'));
    const mixed = ['animate-fade-in-up', 'animate-fade-in', 'animate-slide-up', 'animate-in'].map((c) => `<section className="${c}">x</section>`).join('\n');
    assert.ok(!lintText('u5.tsx', `export const A = () => <main>\n${mixed}\n</main>;\n`).includes('uniform-entrance-animation'));
  });
});

describe('lint does not flag names and references that only look like the things it hunts (REQ-9)', () => {
  const found = (name: string, text: string, rule: string): boolean => lint([put(name, text)]).findings.some((f) => f.rule === rule);

  test('foobar and fooBar are variable names, "foo bar" is a placeholder', () => {
    assert.equal(found('a.tsx', 'const foobar = 1;\nconst fooBar = 2;\nexport const A = () => <p>{foobar + fooBar}</p>;\n', 'placeholder-names'), false);
    assert.equal(found('a.html', '<p>foo bar</p>\n', 'placeholder-names'), true);
  });

  test('an id reference that looks like a hex color is not a raw color', () => {
    assert.equal(found('a.css', '.a { fill: url(#abc123); mask: url(#fab); filter: url("#deadbeef"); }\n', 'raw-color'), false);
    assert.equal(found('a.html', '<a href="#abc123">x</a><svg><use href="#fab"/></svg>\n', 'raw-color'), false);
    assert.equal(found('a.html', '<p>&#123456; &#x1F600;</p>\n', 'raw-color'), false);
    assert.equal(found('a.css', '.a { color: #abc123; }\n', 'raw-color'), true);
    assert.equal(found('a.css', '.a { background: url(#x) #fab; }\n', 'raw-color'), true);
  });

  test('a fragment reference is not the framework indigo either', () => {
    assert.equal(found('b.html', '<a href="#6366f1">x</a>\n', 'default-indigo-primary'), false);
    assert.equal(found('b.css', ':root { --primary: #6366f1; }\n', 'default-indigo-primary'), true);
  });
});

describe('every mode exits 2 for bad input and writes nothing (REQ-8)', () => {
  const bad: Array<[string, string[]]> = [
    ['no mode', []],
    ['an unknown mode', ['check', 'x']],
    ['doc without a file', ['doc']],
    ['doc with two files', ['doc', 'a.md', 'b.md']],
    ['a missing doc file', ['doc', '/nonexistent/DESIGN.md']],
    ['a folder as a doc', ['doc', SAMPLE]],
    ['an unknown option', ['doc', join(SAMPLE, 'DESIGN.md'), '--strict']],
    ['--require-approved on lint', ['lint', join(LINT, 'lorem-ipsum'), '--require-approved']],
    ['--design on doc', ['doc', join(SAMPLE, 'DESIGN.md'), '--design', 'x']],
    ['sketch without a file', ['sketch']],
    ['a missing sketch', ['sketch', '/nonexistent/s.html']],
    ['a sketch that is not .html', ['sketch', join(SAMPLE, 'brief.md')]],
    ['--font-hosts without hosts', ['sketch', join(SAMPLE, 'sketch-a.html'), '--font-hosts']],
    ['--font-hosts with a bad host', ['sketch', join(SAMPLE, 'sketch-a.html'), '--font-hosts', 'a b']],
    ['--font-hosts on doc', ['doc', join(SAMPLE, 'DESIGN.md'), '--font-hosts', 'a.com']],
    ['lint without a path', ['lint']],
    ['a missing lint path', ['lint', '/nonexistent/src']],
    ['a lint file that is not a ui source', ['lint', join(SAMPLE, 'brief.md')]],
    ['a missing --design file', ['lint', join(LINT, 'lorem-ipsum'), '--design', '/nonexistent/DESIGN.md']],
    ['--design without a file', ['lint', join(LINT, 'lorem-ipsum'), '--design']],
  ];
  for (const [label, args] of bad) {
    test(label, () => {
      const result = run(args);
      assert.equal(result.code, 2);
      assert.equal(result.stdout, '');
      assert.match(result.stderr, /^design-check: /);
    });
  }

  test('a folder without ui sources, a file that is not UTF-8 and a file over 2 MiB are bad input', () => {
    const empty = join(work, 'empty');
    mkdirSync(empty, { recursive: true });
    assert.equal(run(['lint', empty]).code, 2);
    assert.equal(run(['doc', put('bin.md', Buffer.from([0xff, 0xfe, 0x00, 0x41]))]).code, 2);
    assert.equal(run(['sketch', put('big.html', `<!doctype html>${' '.repeat(2 * 1024 * 1024 + 1)}`)]).code, 2);
  });

  test('a run changes no file', () => {
    const before = JSON.stringify(readdirSync(SAMPLE, { recursive: true }));
    run(['doc', join(SAMPLE, 'DESIGN.md')]);
    run(['lint', LINT]);
    run(['sketch', join(SAMPLE, 'sketch-a.html')]);
    assert.equal(JSON.stringify(readdirSync(SAMPLE, { recursive: true })), before);
  });

  test('the checks and the readers use no network, no process and no file write', () => {
    // sketch-gallery.mts and sketch-import.mts each write one file (gallery.html, sketch-d.html) and the first serves on
    // 127.0.0.1; their own tests (sketch-gallery.test.mts, ui.test.mts) pin what they may import and do.
    const dir = repoPath('skills', 'nexus-ui', 'scripts');
    const sources = readdirSync(dir).filter((f) => f.endsWith('.mts') && f !== 'sketch-gallery.mts' && f !== 'sketch-import.mts');
    assert.ok(sources.length >= 7);
    for (const name of ['design-import.mts', 'design-zip.mts', 'design-tokens.mts']) assert.ok(sources.includes(name), name);
    for (const name of sources) {
      subtest(name, () => {
        const text = readFileSync(join(dir, name), 'utf8');
        assert.doesNotMatch(text, /node:(?:http|https|http2|net|tls|dgram|dns|child_process|worker_threads|cluster)\b/);
        assert.doesNotMatch(text, /\bfetch\(|XMLHttpRequest|WebSocket/);
        assert.doesNotMatch(text, /writeFile|appendFile|mkdirSync|rmSync|unlinkSync|renameSync|copyFile|createWriteStream|truncateSync/);
      });
    }
  });

  test('the command line prints the result and sets the exit code', () => {
    const ok = spawnScript(SCRIPT, ['doc', join(SAMPLE, 'DESIGN.md'), '--require-approved']);
    assert.equal(ok.code, 0);
    assert.match(ok.stdout, /^design-check doc: 5 colors, 2 typefaces, 0 gaps\n$/);
    assert.equal(spawnScript(SCRIPT, ['lint', join(LINT, 'gradient-text')]).code, 1);
    const refused = spawnScript(SCRIPT, ['lint']);
    assert.equal(refused.code, 2);
    assert.equal(refused.stdout, '');
  });
});

describe('colors', () => {
  test('the contrast of black on white is 21 and of a mid gray on white is just below 4.5', () => {
    assert.equal(contrastRatio(parseColor('#000')!, parseColor('#fff')!), 21);
    assert.equal(ratioText(contrastRatio(parseColor('#777777')!, parseColor('#ffffff')!)), '4.47');
    assert.ok(contrastRatio(parseColor('#767676')!, parseColor('#ffffff')!) >= 4.5);
  });

  test('forms: short hex, hex with alpha, rgb, hsl, oklch', () => {
    assert.deepEqual(parseColor('#fa0'), { r: 255, g: 170, b: 0, a: 1 });
    assert.equal(parseColor('#ff000080')!.a.toFixed(2), '0.50');
    assert.deepEqual(parseColor('rgb(10, 20, 30)'), { r: 10, g: 20, b: 30, a: 1 });
    assert.deepEqual(parseColor('rgb(10 20 30 / 50%)'), { r: 10, g: 20, b: 30, a: 0.5 });
    const hsl = parseColor('hsl(0 100% 50%)')!;
    assert.equal(Math.round(hsl.r), 255);
    assert.equal(Math.round(hsl.g), 0);
    const white = parseColor('oklch(1 0 0)')!;
    assert.deepEqual([Math.round(white.r), Math.round(white.g), Math.round(white.b)], [255, 255, 255]);
    const black = parseColor('oklch(0% 0 0)')!;
    assert.deepEqual([Math.round(black.r), Math.round(black.g), Math.round(black.b)], [0, 0, 0]);
  });

  test('things that are not supported colors are null', () => {
    for (const bad of ['', 'red', '#12', '#12345', '#gg0000', 'rgb(1,2)', 'rgb(a b c)', 'var(--x)', 'oklch(0.5 -1 20)', 'currentColor']) {
      assert.equal(parseColor(bad), null, bad);
    }
  });
});

describe('the YAML subset', () => {
  test('nested keys, quotes, comments and flow lists', () => {
    const tree = parseYaml(['a: 1 # one', 'b:', '  c: "x # not a comment"', '  d: \'it\'\'s\'', 'e: [x, "y z"]', 'f:'], 1);
    assert.equal(tree.get('a')!.value, '1');
    const b = tree.get('b')!.value as Map<string, { value: unknown }>;
    assert.equal(b.get('c')!.value, 'x # not a comment');
    assert.equal(b.get('d')!.value, "it's");
    assert.deepEqual(tree.get('e')!.value, ['x', 'y z']);
    assert.equal(tree.get('f')!.value, '');
  });

  test('errors carry the line', () => {
    for (const [lines, line] of [[['a: 1', 'a: 2'], 2], [['a: {b: 1}'], 1], [['  a: 1', 'b: 2'], 1], [['a: "x'], 1], [['x'], 1], [['a: &anchor 1'], 1]] as const) {
      assert.throws(() => parseYaml([...lines], 1), (error) => error instanceof YamlError && error.line === line, lines.join('|'));
    }
  });
});

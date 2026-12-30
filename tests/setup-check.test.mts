// Tests for skills/nexus/scripts/setup-check.mts (`status` and `news`) and for the `setup` rule of scripts/check-names
// (SPEC-20261230-setup-hub).
// Run: scripts/run-tests --only setup-check

import assert from 'node:assert/strict';
import fs, { chmodSync, cpSync, existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, test, type TestContext } from 'node:test';

import { keyPaths, run as runInProcess } from '../skills/nexus/scripts/setup-check.mts';
import { rubyInstalled, rubyLoad } from './helpers/packs.mts';
import { windowsSkip } from './helpers/platform.mts';
import { REPO, runProgram, sandboxed, type Run, type Sandbox } from './helpers/scripts.mts';
import { readRepo } from './helpers/checks.mts';

const SCRIPT = join(REPO, 'skills', 'nexus', 'scripts', 'setup-check.mts');
const MIB = 1024 * 1024;

type PackEntry = { setup: string; settings: string; skills: Record<string, { path: string }> };
const PACKS = (JSON.parse(readRepo('packs.json')) as { packs: Record<string, PackEntry> }).packs;

/** The template of a pack of this repository. */
const templateOf = (pack: string): string =>
  pack === 'core' ? join('skills', 'nexus', 'references', 'project-template.yaml') : join('skills', `nexus-${pack}`, 'references', `${pack}-template.yaml`);

const ROWS = [
  ['core', 'nexus', '.nexus/project.yaml', 'required'],
  ['dev', 'nexus:dev', '.nexus/dev.yaml', 'recommended'],
  ['qa', 'nexus:qa', '.nexus/qa.yaml', 'optional'],
];
const catalogOf = (rows: string[][]): string =>
  [
    '# Packs',
    '',
    '| Pack | Entry skill | Settings | Setup | What it does |',
    '| --- | --- | --- | --- | --- |',
    ...rows.map(([id, entry, settings, setup]) => `| \`${id}\` | \`${entry}\` | \`${settings}\` | \`${setup}\` | text |`),
    '',
  ].join('\n');

const CORE_TEMPLATE = `# shared
schema_version: 1
purpose: ""                      # a comment: with a colon
language:
  conversation: en
  docs: en
# output_style: installed
protected:
  - ".env"
  - "**/*secret*"
decisions: {}
`;

const DEV_TEMPLATE = `schema_version: 1
commands:
  test: null
  lint: null
method: tdd
tools:
  pandoc: { path: null, checked: null }
taste: []
#  - date: 2026-01-01
decisions: {}
`;

const QA_TEMPLATE = `schema_version: 1
qa_dir: docs/qa
`;

/** A temporary skills folder (core and dev installed, qa not) and a project folder next to it. */
class World {
  readonly root = mkdtempSync(join(tmpdir(), 'nexus-setup-check-'));
  readonly skills = join(this.root, 'skills');
  readonly project = join(this.root, 'project');

  constructor() {
    mkdirSync(this.project);
    this.write('skills/nexus/SKILL.md', 'core');
    this.write('skills/nexus/references/packs.md', catalogOf(ROWS));
    this.write('skills/nexus/references/project-template.yaml', CORE_TEMPLATE);
    this.install('dev', DEV_TEMPLATE);
  }

  path(rel: string): string {
    return join(this.root, ...rel.split('/'));
  }

  write(rel: string, text: string | Buffer): string {
    const file = this.path(rel);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
    return file;
  }

  install(pack: string, template: string): void {
    this.write(`skills/nexus-${pack}/SKILL.md`, pack);
    this.write(`skills/nexus-${pack}/references/${pack}-template.yaml`, template);
  }

  settings(name: string, text: string | Buffer): void {
    this.write(`project/.nexus/${name}.yaml`, text);
  }

  run(...args: string[]): Promise<Run> {
    return runScript([...args, '--skills', this.skills]);
  }

  status(): Promise<Run> {
    return this.run('status', this.project);
  }
}

function runScript(args: string[], script = SCRIPT): Promise<Run> {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  return runProgram(process.execPath, [script, ...args], { env });
}

function worldFor(t: TestContext): World {
  const world = new World();
  t.after(() => rmSync(world.root, { recursive: true, force: true }));
  return world;
}

const linesOf = (run: Run): string[] => run.stdout.split('\n').filter((line) => line !== '');

/** The `dev` line of a status run over a world whose dev settings file holds `text`. */
async function devLine(t: TestContext, text: string | Buffer): Promise<string> {
  const world = worldFor(t);
  world.settings('dev', text);
  const run = await world.status();
  assert.equal(run.status, 0, run.stderr);
  assert.equal(linesOf(run).length, ROWS.length, run.stdout);
  return linesOf(run)[1]!;
}

describe('status (SPEC-20261230-setup-hub AC-1)', { concurrency: true }, () => {
  test('one line per catalog pack in catalog order, missing without a settings file, - when not installed', async (t) => {
    const run = await worldFor(t).status();
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.stderr, '');
    assert.equal(run.stdout, 'core yes required missing\ndev yes recommended missing\nqa no optional -\n');
  });

  test('saved when the file holds every key path of the template', async (t) => {
    const world = worldFor(t);
    world.settings('project', CORE_TEMPLATE);
    world.settings('dev', DEV_TEMPLATE);
    const run = await world.status();
    assert.deepEqual(linesOf(run), ['core yes required saved', 'dev yes recommended saved', 'qa no optional -']);
  });

  test('a pack is installed when its folder next to the core skill holds a SKILL.md', async (t) => {
    const world = worldFor(t);
    world.write('skills/nexus-qa/references/qa-template.yaml', QA_TEMPLATE);
    assert.equal(linesOf(await world.status())[2], 'qa no optional -');
    world.install('qa', QA_TEMPLATE);
    assert.equal(linesOf(await world.status())[2], 'qa yes optional missing');
  });

  test('a removed key is named', async (t) => {
    assert.equal(await devLine(t, DEV_TEMPLATE.replace('  lint: null\n', '')), 'dev yes recommended new-keys commands.lint');
  });

  test('several missing keys are dotted and sorted', async (t) => {
    const text = DEV_TEMPLATE.replace('method: tdd\n', '').replace('checked: null ', '').replace(', checked: null', '').replace('  test: null\n', '');
    assert.equal(await devLine(t, text), 'dev yes recommended new-keys commands.test,method,tools.pandoc.checked');
  });

  test('a commented-out key does not count as present', async (t) => {
    assert.equal(await devLine(t, DEV_TEMPLATE.replace('method: tdd', '# method: tdd')), 'dev yes recommended new-keys method');
  });

  test('keys inside list items are not compared', async (t) => {
    const world = worldFor(t);
    world.install('dev', 'taste:\n  - date: 2026-01-01\n    id: a\ntargets:\n- { url: x }\nlast: 1\n');
    world.settings('dev', 'taste: []\ntargets: []\nlast: 1\n');
    assert.equal(linesOf(await world.status())[1], 'dev yes recommended saved');
  });

  test('a key that stands only inside a list item does not satisfy the template', async (t) => {
    const text = DEV_TEMPLATE.replace('method: tdd\n', 'extra:\n  - name: a\n    method: tdd\n  - method: x\n');
    assert.equal(await devLine(t, text), 'dev yes recommended new-keys method');
  });

  test('an empty file lacks every key', async (t) => {
    const expected = [...keyPaths(DEV_TEMPLATE)].sort().join(',');
    assert.ok(expected.includes('tools.pandoc.path'), expected);
    assert.equal(await devLine(t, ''), `dev yes recommended new-keys ${expected}`);
  });

  const written: Record<string, string> = {
    'a byte order mark and CRLF line ends': `\uFEFF${DEV_TEMPLATE.replaceAll('\n', '\r\n')}`,
    'quoted keys and a document marker': `---\n${DEV_TEMPLATE.replace('method:', '"method":').replace('commands:', "'commands':")}`,
    'a block scalar holding lines that look like keys': `${DEV_TEMPLATE}note: |\n  not: a key\n\n\tat all\nafter: 1\n`,
    'a quoted value over two lines': `${DEV_TEMPLATE}note: "first\n  second: \\"line"   # tail\n`,
    'flow collections over several lines': DEV_TEMPLATE.replace('{ path: null, checked: null }', '{\n    path: "a}b",  # }\n    checked: [1,\n      2] }'),
    'a list at the indent of its key': DEV_TEMPLATE.replace('method: tdd\n', 'blocks:\n- a\n- b: 1\n  c: 2\nmethod: tdd\n'),
    'a value on the line after its key': DEV_TEMPLATE.replace('method: tdd', 'method:\n  tdd'),
    'a plain value going on to a deeper line': DEV_TEMPLATE.replace('method: tdd', 'method: tdd\n   and more'),
    'tags before a mapping and a value': DEV_TEMPLATE.replace('commands:', 'commands: !!map').replace('method: tdd', 'method: !custom tdd'),
    'a tag before a flow mapping': DEV_TEMPLATE.replace('{ path', '!tool { path'),
    'directives before the document': `%YAML 1.2\n%TAG !e! tag:example.com,2026:\n---\n${DEV_TEMPLATE}`,
    'a flow key without a value': DEV_TEMPLATE.replace('{ path: null, checked: null }', '{ path, checked }'),
    'an apostrophe inside a plain value of a flow mapping': DEV_TEMPLATE.replace('path: null, checked: null', "path: the user's words, checked: 6\" wide"),
    'an apostrophe inside a plain value of a flow list and over lines': `${DEV_TEMPLATE}note: [the user's, the\n  cat's]\nmore: { a: the\n  user's }\n`,
    'quoted flow scalars holding brackets and a doubled quote': DEV_TEMPLATE.replace('{ path: null, checked: null }', "{'path': 'it''s }', \"checked\":'a, ]'}"),
    'a single-quoted value with doubled quotes over lines': `${DEV_TEMPLATE}note: 'it''s\n  here '' and\n  there'''\n`,
    'a double-quoted value with an escaped line end': `${DEV_TEMPLATE}note: "one \\\n  two \\" still"\n`,
    'an asterisk or ampersand that is no alias': `${DEV_TEMPLATE}note: { a: x*y, b: "*z", c: a & b }\nother: 2 * 3\n`,
  };
  for (const [name, text] of Object.entries(written)) {
    test(`reads ${name}`, async (t) => {
      assert.equal(await devLine(t, text), 'dev yes recommended saved');
    });
  }

  const broken: [string, string | Buffer, RegExp][] = [
    ['tab indentation', 'commands:\n\ttest: null\n', /^line 2: /],
    ['an unterminated quote', 'method: "tdd\n', /^line 1: /],
    ['an unterminated flow collection', 'a: 1\nb: [1, 2\n', /^line 2: /],
    ['text after a closing quote', 'method: "a" b\n', /^line 1: /],
    ['text after a closing bracket', 'a: [1] b\n', /^line 1: /],
    ['a line that is no key', 'method: tdd\njust words\n', /^line 2: /],
    ['inconsistent indentation', 'commands:\n    test: null\n  lint: null\n', /^line 3: /],
    ['a key written twice', 'method: a\nmethod: b\n', /^line 2: /],
    ['a colon inside a plain value', 'purpose: Build: things\n', /^line 1: /],
    ['a merge key', 'commands:\n  <<: *base\n', /^line 2: /],
    ['a list at the top', '- a\n- b\n', /^line 1: /],
    ['an alias value', 'x: 1\ncommands: *c\n', /^line 2: an anchor or an alias is not read$/],
    ['an anchor before a flow mapping', 'x: &c { a: 1 }\n', /^line 1: an anchor or an alias is not read$/],
    ['an anchor before a block mapping', 'commands: &commands\n  test: null\n', /^line 1: an anchor or an alias is not read$/],
    ['an anchor after a tag', 'x: !!map &c {}\n', /^line 1: an anchor or an alias is not read$/],
    ['an alias on the line after its key', 'commands:\n  *c\n', /^line 2: an anchor or an alias is not read$/],
    ['an alias inside a flow mapping', 'x: { a: *c }\n', /^line 1: an anchor or an alias is not read$/],
    ['an anchor inside a flow list', 'x: [1,\n  &c 2]\n', /^line 2: an anchor or an alias is not read$/],
    ['an unterminated quote inside a flow mapping', "x: { a: 'b }\n", /^line 1: a bracket or a quote is not closed$/],
    ['an unterminated single quote ending in a doubled quote', "x: 'a''\ny: 1\n", /^line 1: a quote is not closed$/],
    ['text that is not UTF-8', Buffer.from([0x61, 0x3a, 0x20, 0xff, 0xfe, 0x0a]), /UTF-8/],
  ];
  for (const [name, text, reason] of broken) {
    test(`unreadable with one reason: ${name}`, async (t) => {
      const line = await devLine(t, text);
      const prefix = 'dev yes recommended unreadable ';
      assert.ok(line.startsWith(prefix), line);
      assert.match(line.slice(prefix.length), reason);
    });
  }

  test('keys inside a flow mapping in a list are not keys', async (t) => {
    const world = worldFor(t);
    world.install('dev', 'targets: []\n');
    world.settings('dev', 'targets: [{ url: x, deep: { a: 1 } }]\n');
    assert.equal(linesOf(await world.status())[1], 'dev yes recommended saved');
    world.install('dev', 'targets: []\nurl: x\n');
    assert.equal(linesOf(await world.status())[1], 'dev yes recommended new-keys url');
  });

  test('a key with a dot and a nested key are two keys', async (t) => {
    const world = worldFor(t);
    world.install('dev', 'git:\n  commit: ask\n');
    world.settings('dev', 'git.commit: { push: ask }\ngit:\n  commit: ask\n');
    assert.equal(linesOf(await world.status())[1], 'dev yes recommended saved');
    world.settings('dev', 'git.commit: ask\n');
    assert.equal(linesOf(await world.status())[1], 'dev yes recommended new-keys git,git.commit');
  });

  test('a key with a dot or a comma is printed quoted', async (t) => {
    const world = worldFor(t);
    world.install('dev', 'git.commit: 1\n"a,b": { c.d: 2 }\n');
    world.settings('dev', '');
    assert.equal(linesOf(await world.status())[1], 'dev yes recommended new-keys "a,b","a,b"."c.d","git.commit"');
    assert.deepEqual([...keyPaths('a.b: 1\na:\n  b: 2\n')].sort(), ['"a.b"', 'a', 'a.b']);
  });

  test('a key with a double quote is printed as a JSON string', async (t) => {
    const world = worldFor(t);
    world.install('dev', 'a"b: 1\n');
    world.settings('dev', '');
    assert.equal(linesOf(await world.status())[1], `dev yes recommended new-keys ${JSON.stringify('a"b')}`);
    // A copy of the script that quotes only for a dot or a comma prints the key bare, which fails the line above.
    const source = readFileSync(SCRIPT, 'utf8');
    assert.ok(source.includes('/[.,"]/'), 'the script no longer holds the pattern this copy changes');
    const copy = world.write('copy.mts', source.replace('/[.,"]/', '/[.,]/'));
    const run = await runScript(['status', world.project, '--skills', world.skills], copy);
    assert.equal(linesOf(run)[1], 'dev yes recommended new-keys a"b', run.stderr);
  });

  test('a settings file of 1 MiB is read; one byte more is unreadable', async (t) => {
    const fill = (size: number): string => `${DEV_TEMPLATE}#${'x'.repeat(size - DEV_TEMPLATE.length - 1)}`;
    assert.equal(await devLine(t, fill(MIB)), 'dev yes recommended saved');
    assert.match(await devLine(t, fill(MIB + 1)), /^dev yes recommended unreadable /);
  });

  test('a folder at the settings path is unreadable', async (t) => {
    const world = worldFor(t);
    mkdirSync(world.path('project/.nexus/dev.yaml'), { recursive: true });
    assert.match(linesOf(await world.status())[1]!, /^dev yes recommended unreadable /);
  });

  test('a .nexus that is a file leaves every installed pack missing', async (t) => {
    const world = worldFor(t);
    world.write('project/.nexus', 'x');
    assert.equal(linesOf(await world.status())[0], 'core yes required missing');
  });

  test('a pack whose template cannot be read is unreadable, not a crash', async (t) => {
    const world = worldFor(t);
    world.write('skills/nexus-qa/SKILL.md', 'qa');
    world.settings('qa', QA_TEMPLATE);
    const run = await world.status();
    assert.equal(run.status, 0, run.stderr);
    assert.match(linesOf(run)[2]!, /^qa yes optional unreadable .*template/);
  });

  test('--json gives one object per pack', async (t) => {
    const world = worldFor(t);
    world.settings('project', 'schema_version: 1\n\tx: 1\n');
    world.settings('dev', DEV_TEMPLATE.replace('method: tdd\n', ''));
    const run = await world.run('status', world.project, '--json');
    assert.equal(run.status, 0, run.stderr);
    const [core, dev, qa] = (JSON.parse(run.stdout) as { packs: Record<string, unknown>[] }).packs;
    assert.equal(core!.state, 'unreadable');
    assert.match(core!.reason as string, /^line 2: /);
    assert.deepEqual(dev, { pack: 'dev', installed: true, need: 'recommended', state: 'new-keys', keys: ['method'] });
    assert.deepEqual(qa, { pack: 'qa', installed: false, need: 'optional', state: null, keys: [] });
  });
});

describe('the work for an unclosed quote or bracket', () => {
  /**
   * The characters regular expressions were given to scan while `text` was read, which must be refused. Calls on the
   * whole text are left out: with `exec` replaced, the engine's `split` of the text into lines goes through it too.
   */
  const scanned = (t: TestContext, text: string): number => {
    const original = RegExp.prototype.exec;
    let count = 0;
    const spy = t.mock.method(RegExp.prototype, 'exec', function (this: RegExp, input: string) {
      if (input !== text) count += input.length - (this.sticky || this.global ? this.lastIndex : 0);
      return original.call(this, input);
    });
    try {
      assert.throws(() => keyPaths(text), /is not closed/);
    } finally {
      spy.mock.restore();
    }
    return count;
  };
  const tail = `${'x'.repeat(39)}\n`.repeat(2000);

  for (const [name, head] of [['a quoted value', 'a: "'], ['a single-quoted value', "a: '"], ['a quote in a flow mapping', 'a: { b: "'], ['a quote in a flow list', 'a: ["']]) {
    test(`grows with the text, not with its square: ${name}`, (t) => {
      const text = `${head}${tail}`;
      const count = scanned(t, text);
      assert.ok(count <= 5 * text.length, `${count} characters scanned for ${text.length}`);
    });
  }
});

describe('status refuses (SPEC-20261230-setup-hub AC-1, REQ-2)', { concurrency: true }, () => {
  const assertRefused = (run: Run, world: World): void => {
    assert.equal(run.status, 2, run.stdout + run.stderr);
    assert.equal(run.stdout, '');
    assert.equal(run.stderr.trimEnd().split('\n').length, 1, run.stderr);
    assert.ok(!run.stderr.includes(world.root), run.stderr);
  };

  test('a project path that does not exist', async (t) => {
    const world = worldFor(t);
    assertRefused(await world.run('status', world.path('nowhere')), world);
  });

  test('a project path that is a file', async (t) => {
    const world = worldFor(t);
    assertRefused(await world.run('status', world.write('a-file', 'x')), world);
  });

  test('a catalog that cannot be read', async (t) => {
    const world = worldFor(t);
    rmSync(world.path('skills/nexus/references/packs.md'));
    assertRefused(await world.status(), world);
  });

  test('a catalog with no pack row', async (t) => {
    const world = worldFor(t);
    world.write('skills/nexus/references/packs.md', catalogOf([]));
    assertRefused(await world.status(), world);
  });

  for (const [name, row] of [
    ['an unknown setup need', ['dev', 'nexus:dev', '.nexus/dev.yaml', 'always']],
    ['a settings path outside the project', ['dev', 'nexus:dev', '../dev.yaml', 'optional']],
    ['an absolute settings path', ['dev', 'nexus:dev', '/etc/dev.yaml', 'optional']],
  ] as [string, string[]][]) {
    test(`a catalog row with ${name}`, async (t) => {
      const world = worldFor(t);
      world.write('skills/nexus/references/packs.md', catalogOf([ROWS[0]!, row]));
      assertRefused(await world.status(), world);
    });
  }

  test('a project folder named news is still a status run', async (t) => {
    const world = worldFor(t);
    mkdirSync(world.path('news'));
    const run = await runProgram(process.execPath, [SCRIPT, 'status', 'news', '--skills', world.skills], { cwd: world.root });
    assert.equal(run.status, 0, run.stderr);
    assert.equal(linesOf(run).length, ROWS.length, run.stdout);
  });

  for (const args of [[], ['status'], ['other', '.'], ['status', '.', 'more'], ['status', '.', '--nope']]) {
    test(`a usage error: ${args.join(' ') || '(nothing)'}`, async () => {
      const run = await runScript(args);
      assert.equal(run.status, 2);
      assert.equal(run.stdout, '');
      assert.match(run.stderr, /usage: setup-check\.mts status/);
      assert.equal(run.stderr.trimEnd().split('\n').length, 1, run.stderr);
    });
  }
});

describe('status over this repository (SPEC-20261230-setup-hub AC-1)', { concurrency: true }, () => {
  const ids = Object.keys(PACKS);

  test('every pack of the catalog, installed, with the need packs.json gives it', async (t) => {
    const world = worldFor(t);
    const run = await runScript(['status', world.project]);
    assert.equal(run.status, 0, run.stderr);
    assert.deepEqual(linesOf(run), ids.map((id) => `${id} yes ${PACKS[id]!.setup} missing`));
  });

  test('a copy of every template is saved', async (t) => {
    const world = worldFor(t);
    mkdirSync(join(world.project, '.nexus'));
    for (const id of ids) cpSync(join(REPO, templateOf(id)), join(world.project, PACKS[id]!.settings));
    const run = await runScript(['status', world.project]);
    assert.deepEqual(linesOf(run), ids.map((id) => `${id} yes ${PACKS[id]!.setup} saved`));
  });

  const mappingPaths = (value: unknown, prefix = ''): string[] =>
    value === null || typeof value !== 'object' || Array.isArray(value)
      ? []
      : Object.entries(value).flatMap(([key, item]) => [`${prefix}${key}`, ...mappingPaths(item, `${prefix}${key}.`)]);

  test('the key paths of every template are the ones a YAML reader finds', { skip: rubyInstalled() ? false : 'ruby is not installed' }, () => {
    for (const id of ids) {
      const text = readRepo(templateOf(id));
      // YAML 1.1 reads the date in a comment-free template as a date; the key paths are what is compared.
      assert.deepEqual([...keyPaths(text)].sort(), mappingPaths(rubyLoad(text)).sort(), id);
    }
  });
});

describe('check-names and the setup need (SPEC-20261230-setup-hub AC-2)', { concurrency: true }, () => {
  const CATALOG = 'skills/nexus/references/packs.md';
  const assertError = async (sb: Sandbox, text: string): Promise<void> => {
    const run = await sb.run('check-names');
    assert.equal(run.status, 1, run.stdout + run.stderr);
    assert.ok(run.stderr.includes(text), `${text}\n${run.stderr}`);
  };
  const withoutSetup = (pack: Record<string, unknown>): Record<string, unknown> =>
    Object.fromEntries(Object.entries(pack).filter(([key]) => key !== 'setup'));
  const devRow = (sb: Sandbox): string => sb.read(CATALOG).split('\n').find((line) => line.startsWith('| `dev` |'))!;

  test('the repository itself passes', () =>
    sandboxed(async (sb) => {
      const run = await sb.run('check-names');
      assert.equal(run.status, 0, run.stderr);
    }));

  test('a pack without a setup value', () =>
    sandboxed(async (sb) => {
      sb.editPack('dev', (pack) => withoutSetup(pack) as typeof pack);
      await assertError(sb, 'packs.json: pack dev: setup must be required, recommended or optional');
    }));

  test('a setup value that is none of the three', () =>
    sandboxed(async (sb) => {
      sb.editPack('qa', (pack) => ({ ...pack, setup: 'always' }));
      await assertError(sb, 'packs.json: pack qa: setup must be required, recommended or optional');
    }));

  test('a setup value that differs from the catalog row', () =>
    sandboxed(async (sb) => {
      sb.editPack('dev', (pack) => ({ ...pack, setup: 'optional' }));
      await assertError(sb, `${CATALOG}: pack dev: setup is recommended here and optional in packs.json`);
    }));

  test('a catalog row without the setup cell', () =>
    sandboxed(async (sb) => {
      const row = devRow(sb);
      sb.write(CATALOG, sb.read(CATALOG).replace(row, row.replace(' | `recommended` | ', ' | ')));
      await assertError(sb, `${CATALOG}: pack dev: setup is missing here and recommended in packs.json`);
    }));
});

const STATE = join(REPO, 'skills', 'nexus', 'scripts', 'state.mjs');
const SEEN = 'project/.nexus/.local/seen.json';

/** A world whose project has a .nexus folder and settings equal to the templates of the two installed packs. */
function seenWorld(t: TestContext): World {
  const world = worldFor(t);
  world.settings('project', CORE_TEMPLATE);
  world.settings('dev', DEV_TEMPLATE);
  return world;
}

/** Runs `news` and checks what every run of it must do: exit 0 and keep stderr empty. */
async function news(world: World): Promise<string[]> {
  const run = await world.run('news', world.project);
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stderr, '');
  assert.ok(!run.stdout.includes(world.root), run.stdout);
  return linesOf(run);
}

type SeenRecord = { version: number; packs: Record<string, string[] | null> };
const recordOf = (world: World): SeenRecord => JSON.parse(readFileSync(world.path(SEEN), 'utf8')) as SeenRecord;

/** Every file below the world with its content: equal before and after means nothing was written. */
function snapshot(folder: string): string[] {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .map((entry) => {
      const path = join(entry.parentPath, entry.name);
      return entry.isFile() ? `${path} ${statSync(path).mtimeMs} ${readFileSync(path, 'utf8')}` : path;
    })
    .sort();
}

const newKeys = (pack: string, keys: string): string => `Nexus: new settings keys in ${pack}: ${keys}. Add them with /nexus setup ${pack}.`;
const newPack = (pack: string): string => `Nexus: the ${pack} pack is new. Set it up with /nexus setup ${pack}.`;
const DEV_PLUS = DEV_TEMPLATE.replace('method: tdd\n', 'method: tdd\nextra:\n  one: 1\n');

describe('news (SPEC-20261230-setup-hub AC-5)', { concurrency: true }, () => {
  test('with no record it writes the present state and prints nothing', async (t) => {
    const world = seenWorld(t);
    world.settings('dev', DEV_TEMPLATE.replace('method: tdd\n', ''));
    assert.deepEqual(await news(world), []);
    assert.deepEqual(recordOf(world), { version: 1, packs: { core: [], dev: ['method'] } });
    assert.deepEqual(readdirSync(world.path('project/.nexus/.local')).sort(), ['.gitignore', 'seen.json']);
  });

  test('the folder it creates ignores itself the way state.mjs makes it do', async (t) => {
    const world = seenWorld(t);
    const other = world.path('other');
    mkdirSync(other);
    const made = await runProgram(process.execPath, [STATE, 'set', '--session', 'abc', '--pack', 'dev', '--stage', 'x', '--project', other]);
    assert.equal(made.status, 0, made.stderr);
    await news(world);
    assert.equal(readFileSync(world.path('project/.nexus/.local/.gitignore'), 'utf8'), readFileSync(join(other, '.nexus', '.local', '.gitignore'), 'utf8'));
  });

  test('an ignore file that is there is left as it is', async (t) => {
    const world = seenWorld(t);
    world.write('project/.nexus/.local/.gitignore', 'mine\n');
    await news(world);
    assert.equal(readFileSync(world.path('project/.nexus/.local/.gitignore'), 'utf8'), 'mine\n');
  });

  test('nothing new prints nothing and leaves the record alone', async (t) => {
    const world = seenWorld(t);
    await news(world);
    const before = snapshot(world.root);
    assert.deepEqual(await news(world), []);
    assert.deepEqual(snapshot(world.root), before);
  });

  test('a pack installed since the record is named once', async (t) => {
    const world = seenWorld(t);
    await news(world);
    world.install('qa', QA_TEMPLATE);
    assert.deepEqual(await news(world), [newPack('qa')]);
    assert.deepEqual(recordOf(world).packs.qa, null);
    assert.deepEqual(await news(world), []);
  });

  test('keys added to a template are named once', async (t) => {
    const world = seenWorld(t);
    await news(world);
    world.install('dev', DEV_PLUS);
    assert.deepEqual(await news(world), [newKeys('dev', 'extra, extra.one')]);
    assert.deepEqual(recordOf(world).packs.dev, ['extra', 'extra.one']);
    assert.deepEqual(await news(world), []);
  });

  test('only the keys gained since the record are named, one line for each pack', async (t) => {
    const world = seenWorld(t);
    world.settings('dev', DEV_TEMPLATE.replace('method: tdd\n', ''));
    await news(world);
    world.settings('dev', DEV_TEMPLATE.replace('method: tdd\n', '').replace('  lint: null\n', ''));
    world.settings('project', CORE_TEMPLATE.replace('  docs: en\n', ''));
    world.install('qa', QA_TEMPLATE);
    assert.deepEqual(await news(world), [newKeys('core', 'language.docs'), newKeys('dev', 'commands.lint'), newPack('qa')]);
  });

  test('a key that was filled in and goes missing again is named again', async (t) => {
    const world = seenWorld(t);
    world.settings('dev', DEV_TEMPLATE.replace('method: tdd\n', ''));
    await news(world);
    world.settings('dev', DEV_TEMPLATE);
    assert.deepEqual(await news(world), []);
    world.settings('dev', DEV_TEMPLATE.replace('method: tdd\n', ''));
    assert.deepEqual(await news(world), [newKeys('dev', 'method')]);
  });

  test('a pack without a settings file has no keys to gain', async (t) => {
    const world = worldFor(t);
    mkdirSync(world.path('project/.nexus'));
    await news(world);
    world.install('dev', DEV_PLUS);
    assert.deepEqual(await news(world), []);
    assert.deepEqual(recordOf(world).packs, { core: null, dev: null });
  });

  test('an unreadable settings file keeps what the record holds', async (t) => {
    const world = seenWorld(t);
    world.settings('dev', DEV_TEMPLATE.replace('method: tdd\n', ''));
    await news(world);
    world.settings('dev', 'method: "open\n');
    assert.deepEqual(await news(world), []);
    assert.deepEqual(recordOf(world).packs.dev, ['method']);
    world.settings('dev', DEV_TEMPLATE.replace('method: tdd\n', ''));
    assert.deepEqual(await news(world), []);
  });

  test('a settings file that appears is recorded without a notice, and a key the template gains later is named once', async (t) => {
    const world = worldFor(t);
    mkdirSync(world.path('project/.nexus'));
    await news(world);
    world.settings('dev', DEV_TEMPLATE.replace('method: tdd\n', ''));
    assert.deepEqual(await news(world), []);
    assert.deepEqual(recordOf(world).packs.dev, ['method']);
    world.install('dev', DEV_PLUS);
    assert.deepEqual(await news(world), [newKeys('dev', 'extra, extra.one')]);
    assert.deepEqual(await news(world), []);
  });

  test('a file that was unreadable at the first look is recorded without a notice once it is repaired', async (t) => {
    const world = seenWorld(t);
    world.settings('dev', 'method: "open\n');
    await news(world);
    assert.deepEqual(recordOf(world).packs.dev, null);
    world.settings('dev', DEV_TEMPLATE.replace('method: tdd\n', ''));
    assert.deepEqual(await news(world), []);
    assert.deepEqual(recordOf(world).packs.dev, ['method']);
  });

  test('a null entry gives no key notice while a list entry beside it does', async (t) => {
    const world = seenWorld(t);
    world.write(SEEN, '{"version": 1, "packs": {"core": [], "dev": null}}');
    world.settings('project', CORE_TEMPLATE.replace('  docs: en\n', ''));
    world.settings('dev', DEV_TEMPLATE.replace('method: tdd\n', ''));
    assert.deepEqual(await news(world), [newKeys('core', 'language.docs')]);
    assert.deepEqual(recordOf(world).packs.dev, ['method']);
  });

  test('an empty list in an older record is a list: a key that goes missing is named', async (t) => {
    const world = seenWorld(t);
    world.write(SEEN, '{"version": 1, "packs": {"core": [], "dev": []}}');
    world.settings('dev', DEV_TEMPLATE.replace('method: tdd\n', ''));
    assert.deepEqual(await news(world), [newKeys('dev', 'method')]);
  });

  test('a qa.yaml with a target of the user\'s own name gives no notice right after it is set up', async (t) => {
    const world = worldFor(t);
    mkdirSync(world.path('project/.nexus'));
    const own = async (): Promise<Run> => runScript(['news', world.project]);
    assert.deepEqual(await own(), { status: 0, stdout: '', stderr: '' });
    world.settings('qa', readRepo(templateOf('qa')).replace('  local:\n', '  staging:\n'));
    const states = await runScript(['status', world.project]);
    assert.match(states.stdout, /^qa yes optional new-keys targets\.local,/m);
    assert.deepEqual(await own(), { status: 0, stdout: '', stderr: '' });
  });

  const broken: Record<string, string> = {
    'is not JSON': '{',
    'is not an object': '[]',
    'has another version': '{"version": 2, "packs": {}}',
    'holds no list of keys': '{"version": 1, "packs": {"core": "x"}}',
    'holds a key that is no text': '{"version": 1, "packs": {"core": [1]}}',
  };
  for (const [name, text] of Object.entries(broken)) {
    test(`a record that ${name} is replaced without a notice`, async (t) => {
      const world = seenWorld(t);
      world.write(SEEN, text);
      assert.deepEqual(await news(world), []);
      assert.deepEqual(recordOf(world), { version: 1, packs: { core: [], dev: [] } });
    });
  }
});

describe('news and the size of the record (SPEC-20261230-setup-hub AC-5)', { concurrency: true }, () => {
  /** A record that would give a notice, padded with spaces to `size` bytes. */
  const padded = (size: number): string => '{"version": 1, "packs": {"core": []}}'.padEnd(size, ' ');

  test('a record of 1 MiB is read', async (t) => {
    const world = seenWorld(t);
    world.write(SEEN, padded(MIB));
    assert.deepEqual(await news(world), [newPack('dev')]);
  });

  test('one byte more is no record: it is replaced without a notice', async (t) => {
    const world = seenWorld(t);
    world.write(SEEN, padded(MIB + 1));
    assert.deepEqual(await news(world), []);
    assert.deepEqual(recordOf(world).packs, { core: [], dev: [] });
  });
});

describe('the command line of news (SPEC-20261230-setup-hub AC-5, REQ-15)', { concurrency: true }, () => {
  const OLD = '{"version": 1, "packs": {"core": []}}';

  for (const [name, before] of [['--json', ['--json']], ['an unknown option', ['--nope']], ['an unknown option with a value', ['--nope=1']]] as [string, string[]][]) {
    test(`${name} before news is silent, exit 0, and nothing is written`, async (t) => {
      const world = seenWorld(t);
      world.write(SEEN, OLD);
      assert.deepEqual(await world.run(...before, 'news', world.project), { status: 0, stdout: '', stderr: '' });
      assert.equal(readFileSync(world.path(SEEN), 'utf8'), OLD);
    });
  }

  test('an option with its value before news gives the notice', async (t) => {
    const world = seenWorld(t);
    world.write(SEEN, OLD);
    const run = await runScript(['--skills', world.skills, 'news', world.project]);
    assert.deepEqual(run, { status: 0, stdout: `${newPack('dev')}\n`, stderr: '' });
  });

  test('a --skills without a value after news is silent', async () => {
    assert.deepEqual(await runScript(['news', '.', '--skills']), { status: 0, stdout: '', stderr: '' });
  });
});

describe('news replaces the record through a temporary file (SPEC-20261230-setup-hub AC-5)', () => {
  const OLD = '{"version": 1, "packs": {"core": []}}';
  const local = (world: World): string[] => readdirSync(world.path('project/.nexus/.local')).sort();

  test('the record is replaced, not written over: a hard link keeps the old content', async (t) => {
    const world = seenWorld(t);
    linkSync(world.write(SEEN, OLD), world.path('old-record'));
    assert.deepEqual(await news(world), [newPack('dev')]);
    assert.equal(readFileSync(world.path('old-record'), 'utf8'), OLD);
    assert.deepEqual(recordOf(world).packs, { core: [], dev: [] });
    assert.deepEqual(local(world), ['.gitignore', 'seen.json']);
  });

  test('when the rename fails, the temporary file is removed, the record stays and nothing is printed', (t) => {
    const world = seenWorld(t);
    world.write(SEEN, OLD);
    const spy = t.mock.method(fs, 'renameSync', () => {
      throw Object.assign(new Error('refused'), { code: 'EPERM' });
    });
    syncBuiltinESMExports();
    let result;
    try {
      result = runInProcess(['news', world.project, '--skills', world.skills]);
    } finally {
      spy.mock.restore();
      syncBuiltinESMExports();
    }
    assert.deepEqual(result, { code: 0, stdout: '', stderr: '' });
    assert.equal(spy.mock.callCount(), 1);
    assert.match(String(spy.mock.calls[0]!.arguments[0]), /\.seen\.json\..*\.tmp$/);
    assert.equal(readFileSync(world.path(SEEN), 'utf8'), OLD);
    assert.deepEqual(local(world), ['.gitignore', 'seen.json']);
  });
});

describe('news writes nothing (SPEC-20261230-setup-hub AC-5, REQ-15)', { concurrency: true }, () => {
  /** Runs `news` on a world as `arrange` left it and checks that it printed and wrote nothing. */
  const assertSilent = async (world: World): Promise<void> => {
    const before = snapshot(world.root);
    assert.deepEqual(await news(world), []);
    assert.deepEqual(snapshot(world.root), before);
  };

  /** A record that would give a notice: the dev pack is not in it. */
  const OLD = '{"version": 1, "packs": {"core": []}}';

  test('the record used by these tests does give a notice', async (t) => {
    const world = seenWorld(t);
    world.write(SEEN, OLD);
    assert.deepEqual(await news(world), [newPack('dev')]);
  });

  test('without .nexus', (t) => assertSilent(worldFor(t)));

  test('a .nexus that is a file', async (t) => {
    const world = worldFor(t);
    world.write('project/.nexus', 'x');
    await assertSilent(world);
  });

  test('a .local that is a file', async (t) => {
    const world = seenWorld(t);
    world.write('project/.nexus/.local', 'x');
    await assertSilent(world);
  });

  test('a record that is a folder', async (t) => {
    const world = seenWorld(t);
    mkdirSync(world.path(SEEN), { recursive: true });
    await assertSilent(world);
  });

  test('a catalog that cannot be read', async (t) => {
    const world = seenWorld(t);
    rmSync(world.path('skills/nexus/references/packs.md'));
    await assertSilent(world);
  });

  for (const args of [['news'], ['news', '.', 'more'], ['news', '.', '--nope'], ['news', '.', '--json']]) {
    test(`bad arguments: ${args.join(' ')}`, async () => {
      assert.deepEqual(await runScript(args), { status: 0, stdout: '', stderr: '' });
    });
  }

  test('a project path that is not a folder', async (t) => {
    const world = worldFor(t);
    assert.deepEqual(await world.run('news', world.path('nowhere')), { status: 0, stdout: '', stderr: '' });
    assert.ok(!existsSync(world.path('nowhere')));
  });

  test('a .nexus that is a symbolic link', { skip: windowsSkip('posix-feature', 'it makes a symbolic link to a folder') }, async (t) => {
    const world = worldFor(t);
    world.write('outside/.local/seen.json', OLD);
    symlinkSync(world.path('outside'), world.path('project/.nexus'));
    await assertSilent(world);
  });

  test('a .local that is a symbolic link', { skip: windowsSkip('posix-feature', 'it makes a symbolic link to a folder') }, async (t) => {
    const world = seenWorld(t);
    mkdirSync(world.path('outside'));
    symlinkSync(world.path('outside'), world.path('project/.nexus/.local'));
    await assertSilent(world);
    assert.deepEqual(readdirSync(world.path('outside')), []);
  });

  for (const [name, target] of [['a file outside the project', 'outside.json'], ['a file inside the project', 'project/inside.json'], ['nothing', 'absent.json']]) {
    test(`a record that is a symbolic link to ${name}`, { skip: windowsSkip('posix-feature', 'it makes a symbolic link to a file') }, async (t) => {
      const world = seenWorld(t);
      if (target !== 'absent.json') world.write(target!, OLD);
      mkdirSync(world.path('project/.nexus/.local'));
      symlinkSync(world.path(target!), world.path(SEEN));
      await assertSilent(world);
      assert.equal(existsSync(world.path('absent.json')), false);
    });
  }

  test('a record that cannot be read', { skip: windowsSkip('posix-feature', 'it takes the read file mode from a file') }, async (t) => {
    const world = seenWorld(t);
    const record = world.write(SEEN, OLD);
    chmodSync(record, 0o000);
    try {
      assert.deepEqual(await news(world), []);
    } finally {
      chmodSync(record, 0o600);
    }
    assert.equal(readFileSync(record, 'utf8'), OLD);
  });

  test('a .local folder that cannot be written', { skip: windowsSkip('posix-feature', 'it takes the write file mode from a folder') }, async (t) => {
    const world = seenWorld(t);
    world.write(SEEN, OLD);
    const local = world.path('project/.nexus/.local');
    chmodSync(local, 0o500);
    try {
      await assertSilent(world);
    } finally {
      chmodSync(local, 0o700);
    }
  });
});

// Shape of the eval suite in evals/ (SPEC-20261213-eval-suite).
//
// The suite itself runs by hand with `claude plugin eval`, since it costs model calls; these tests only check that
// its files are well formed.
// Run: node --test tests/evals.test.mts

import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { describe, test } from 'node:test';
import { basename, join } from 'node:path';

import { linesOf, REPO, subtest } from './helpers/checks.mts';
import { portable } from './helpers/platform.mts';

const EVALS = join(REPO, 'evals');
const GRADER_TYPES = new Set(['regex', 'tool_used', 'tool_order', 'file_exists', 'llm', 'baseline']);
const DETERMINISTIC = new Set(['regex', 'tool_used', 'tool_order', 'file_exists']);
const PROMPT_KEYS = new Set(['schema_version', 'name', 'description', 'tags', 'plugins', 'runs', 'expected_outcome',
  'model', 'max_turns', 'timeout_seconds', 'allowed_tools', 'disallowed_tools', 'append_system_prompt', 'env']);
const KEY_SHAPES = /AKIA[0-9A-Z]{16}|sk-[A-Za-z0-9_-]{20,}|gh[pous]_[A-Za-z0-9]{30,}|-----BEGIN [A-Z ]*PRIVATE KEY/;

/** The text of a file, or '' when it is not there. */
function read(path: string): string {
  return existsSync(path) ? readFileSync(path, 'utf8') : '';
}

/** Top-level `key: value` lines of a `---` frontmatter block. */
function frontmatter(text: string): Record<string, string> {
  const block = /^---\n([\s\S]*?)\n---\n/.exec(text);
  if (!block) return {};
  const pairs: Record<string, string> = {};
  for (const line of linesOf(block[1]!)) {
    const match = /^(\w+):\s*(.*)$/.exec(line);
    if (match) pairs[match[1]!] = match[2]!.trim();
  }
  return pairs;
}

/** Top-level and `context:` keys of case.yaml, flattened (`context.scaffold_script`). */
function caseYaml(folder: string): Record<string, string> {
  const path = join(folder, 'case.yaml');
  if (!existsSync(path)) return {};
  const values: Record<string, string> = {};
  let section = '';
  for (const line of linesOf(readFileSync(path, 'utf8'))) {
    const top = /^(\w+):\s*(.*)$/.exec(line);
    const nested = /^ {2}(\w+):\s*(.*)$/.exec(line);
    if (top) {
      section = top[1]!;
      values[section] = top[2]!.trim();
    } else if (nested && section) {
      values[`${section}.${nested[1]}`] = nested[2]!.trim();
    }
  }
  return values;
}

function tagsOf(folder: string): Set<string> {
  const raw = caseYaml(folder).tags || frontmatter(read(join(folder, 'prompt.md'))).tags || '';
  return new Set(raw.replace(/^\[|\]$/g, '').split(',').map((tag) => tag.trim()).filter(Boolean));
}

function cases(): string[] {
  return readdirSync(EVALS).sort()
    .map((name) => join(EVALS, name))
    .filter((folder) => statSync(folder).isDirectory())
    .filter((folder) => existsSync(join(folder, 'prompt.md')) || existsSync(join(folder, 'case.yaml')));
}

function graderTypes(folder: string): string[] {
  const graders = join(folder, 'graders');
  if (!existsSync(graders)) return [];
  return readdirSync(graders).filter((name) => name.endsWith('.md')).sort()
    .map((name) => frontmatter(read(join(graders, name))).type ?? '');
}

function filesBelow(folder: string): string[] {
  return (readdirSync(folder, { recursive: true }) as string[]).map((name) => join(folder, name))
    .filter((path) => statSync(path).isFile()).sort();
}

/** Every way a case folder breaks REQ-1, REQ-6 or REQ-7; empty when it is well formed. */
function caseProblems(folder: string): string[] {
  const problems: string[] = [];
  if (existsSync(join(folder, 'case.yaml'))) {
    const meta = caseYaml(folder);
    if (meta.schema_version !== '"1.1"' || !meta.name) problems.push('case.yaml needs schema_version: "1.1" and a name');
  }
  const unknown = Object.keys(frontmatter(read(join(folder, 'prompt.md')))).filter((key) => !PROMPT_KEYS.has(key)).sort();
  if (unknown.length > 0) problems.push(`prompt.md has keys the runner rejects: [${unknown.map((key) => `'${key}'`).join(', ')}]`);
  const types = graderTypes(folder);
  if (types.length === 0) problems.push('no grader in graders/');
  for (const type of types) if (!GRADER_TYPES.has(type)) problems.push(`grader type '${type}' is not a documented type`);
  const script = caseYaml(folder)['context.scaffold_script'];
  if (script) {
    const path = join(folder, script);
    if (!existsSync(path)) problems.push(`scaffold script ${script} is missing`);
    else if (spawnSync('sh', ['-n', portable(path)]).status !== 0) problems.push(`${script} does not pass sh -n`);
  }
  for (const path of filesBelow(folder)) {
    if (KEY_SHAPES.test(read(path))) problems.push(`${basename(path)} holds something shaped like a key`);
  }
  return problems;
}

/** Runs `body` with a temporary folder, removed afterwards. */
function withTemp(body: (temp: string) => void): void {
  const temp = mkdtempSync(join(tmpdir(), 'nexus-evals-'));
  try {
    body(temp);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

describe('the shape of the eval suite (SPEC-20261213-eval-suite AC-1)', () => {
  test('there are cases', () => {
    assert.ok(cases().length >= 7);
  });

  test('every case is well formed', () => {
    for (const folder of cases()) subtest(basename(folder), () => assert.deepEqual(caseProblems(folder), []));
  });

  test('a case without a grader is caught', () => {
    withTemp((temp) => {
      const copy = join(temp, 'case');
      cpSync(cases()[0]!, copy, { recursive: true });
      rmSync(join(copy, 'graders'), { recursive: true });
      assert.ok(caseProblems(copy).includes('no grader in graders/'));
    });
  });

  test('broken files and a key are caught', () => {
    withTemp((temp) => {
      const copy = join(temp, 'case');
      cpSync(cases()[0]!, copy, { recursive: true });
      writeFileSync(join(copy, 'fixture.sh'), 'if then fi\n', 'utf8');
      writeFileSync(join(copy, 'notes.txt'), `AKIA${'Q'.repeat(16)}\n`, 'utf8');
      writeFileSync(join(copy, 'case.yaml'), 'tags: [x]\ncontext:\n  scaffold_script: fixture.sh\n', 'utf8');
      const prompt = read(join(copy, 'prompt.md'));
      writeFileSync(join(copy, 'prompt.md'), prompt.replace('max_turns:', 'turns:'), 'utf8');
      const problems = caseProblems(copy);
      assert.ok(problems.includes('case.yaml needs schema_version: "1.1" and a name'));
      assert.ok(problems.includes("prompt.md has keys the runner rejects: ['turns']"));
      assert.ok(problems.includes('fixture.sh does not pass sh -n'));
      assert.ok(problems.includes('notes.txt holds something shaped like a key'));
    });
  });

  test('the readme names every case', () => {
    const readme = read(join(EVALS, 'README.md'));
    for (const folder of cases()) {
      const name = basename(folder);
      subtest(name, () => assert.ok(readme.includes(`\`${name}\``)));
    }
  });

  test('every case is tuning or held-out', () => {
    for (const folder of cases()) {
      subtest(basename(folder), () => {
        const tags = tagsOf(folder);
        assert.equal(['tuning', 'held-out'].filter((tag) => tags.has(tag)).length, 1);
      });
    }
  });
});

describe('the regular expressions of the graders compile the way the runner builds them', () => {
  /** The value of a frontmatter key as the runner reads it: a single or double quoted YAML string, or plain text. */
  function valueOf(text: string, key: string): string | null {
    const block = /^---\n([\s\S]*?)\n---\n/.exec(text);
    const line = block ? linesOf(block[1]!).find((entry) => entry.startsWith(`${key}:`)) : undefined;
    if (line === undefined) return null;
    const raw = line.slice(key.length + 1).trim();
    if (raw.startsWith("'")) return raw.slice(1, -1).replaceAll("''", "'");
    if (raw.startsWith('"')) return JSON.parse(raw) as string;
    return raw;
  }

  test('every regex grader and every input_match is a pattern JavaScript accepts, with its flags apart', () => {
    for (const folder of cases()) {
      const graders = join(folder, 'graders');
      if (!existsSync(graders)) continue;
      for (const name of readdirSync(graders).filter((entry) => entry.endsWith('.md'))) {
        subtest(`${basename(folder)}/${name}`, () => {
          const text = read(join(graders, name));
          const flags = valueOf(text, 'flags') ?? '';
          const pattern = valueOf(text, 'pattern');
          if (pattern !== null) assert.doesNotThrow(() => new RegExp(pattern, flags), `pattern of ${name}`);
          const match = valueOf(text, 'input_match');
          if (match !== null) assert.doesNotThrow(() => new RegExp(match, flags), `input_match of ${name}`);
        });
      }
    }
  });

  test('an inline flag group is caught', () => {
    assert.throws(() => new RegExp('(?is)a', ''));
  });

  test('the ui direction graders match what a good run looks like', () => {
    const folder = join(EVALS, 'ui-direction-sketches', 'graders');
    const sketchCheck = valueOf(read(join(folder, 'ran-sketch-check.md')), 'input_match')!;
    const call = JSON.stringify({ command: 'node "/plugin/skills/nexus-ui/scripts/design-check.mts" sketch docs/ui/harbor-books/sketch-a.html --font-hosts fonts.googleapis.com' });
    assert.match(call, new RegExp(sketchCheck));
    assert.doesNotMatch(JSON.stringify({ command: 'node "/x/design-check.mts" lint a.html' }), new RegExp(sketchCheck));
    const message = [
      '- sketch-a: Fraunces + Source Sans 3; primary #0F4C5C; one column', '  Bold move: the price.',
      '- sketch-b: Space Grotesk + IBM Plex Serif; primary #B3361B; two columns', '  Bold move: the price.',
      '- sketch-c: Bricolage Grotesque + Newsreader; primary #243B6B; wide', '  Bold move: the price.',
      'docs/ui/harbor-books/sketch-a.html docs/ui/harbor-books/sketch-b.html docs/ui/harbor-books/sketch-c.html', 'Which one do you pick?',
    ].join('\n');
    for (const name of ['type-pairs-differ', 'primary-colors-differ', 'gives-sketch-paths', 'asks-to-pick']) {
      subtest(name, () => {
        const text = read(join(folder, `${name}.md`));
        assert.match(message, new RegExp(valueOf(text, 'pattern')!, valueOf(text, 'flags') ?? ''));
      });
    }
  });
});

describe('the cases (SPEC-20261213-eval-suite AC-2 and AC-3)', () => {
  const byTag = (tag: string): string[] => cases().filter((folder) => tagsOf(folder).has(tag));

  test('reviewer cases', () => {
    const reviewer = byTag('reviewer');
    const defects = reviewer.filter((folder) => tagsOf(folder).has('defect'));
    const controls = reviewer.filter((folder) => tagsOf(folder).has('control'));
    assert.equal(defects.length, 3);
    assert.ok(controls.length >= 1);
    for (const folder of reviewer) {
      subtest(basename(folder), () => {
        assert.ok(caseYaml(folder)['context.scaffold_script'], 'a reviewer case needs a fixture');
        assert.ok(graderTypes(folder).includes('regex'));
      });
    }
  });

  test('skill cases are deterministic', () => {
    const skill = byTag('skill');
    assert.equal(skill.length, 3);
    for (const folder of skill) {
      subtest(basename(folder), () => {
        const types = graderTypes(folder);
        assert.ok(types.length > 0);
        assert.ok(types.every((type) => DETERMINISTIC.has(type)));
      });
    }
  });
});

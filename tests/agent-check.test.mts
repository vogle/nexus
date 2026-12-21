// Tests for the core skill's agent check script: skills/nexus/scripts/agent-check.mts (follow-up 4: warn when the
// agent files a skill-folder install copied into a project are older than the skill that ships them).
//
// Each test builds a small `skills/` folder in a temporary folder (the core skill with a copy of the script, and pack
// folders with generated agent files) and a project folder beside it. The states run in-process; argv, exit codes and
// the output run a copy of the script. Nothing is written in the repository.
// Run: node --test tests/agent-check.test.mts

import assert from 'node:assert/strict';
import { chmodSync, copyFileSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { check, markerVersion, parseArgs, render, stateOf, UsageError, type Report } from '../skills/nexus/scripts/agent-check.mts';
import { windowsSkip } from './helpers/platform.mts';
import { assertRefused, importedModules, REPO, Sandbox, spawnScript } from './helpers/checks.mts';

const SOURCE = join(REPO, 'skills/nexus/scripts/agent-check.mts');

/** A generated Claude Code agent file at version `version`; `body` changes the bytes without changing the marker. */
function claudeFile(role: string, version: number, body = 'Do the work.'): string {
  return [
    '---',
    `name: dev-${role}`,
    'description: "A test agent."',
    'model: sonnet',
    'effort: medium',
    '---',
    `<!-- nexus-agent ${role} v${version} · generated from references/agents/${role}.md by scripts/render-agents; do not edit -->`,
    '',
    body,
    '',
  ].join('\n');
}

/** A generated Codex agent file: the marker is a TOML comment on the first line. */
function codexFile(role: string, version: number, body = 'Do the work.'): string {
  return [
    `# nexus-agent ${role} v${version} · generated from references/agents/${role}.md by scripts/render-agents; do not edit`,
    `name = "dev-${role}"`,
    `developer_instructions = "${body}"`,
    '',
  ].join('\n');
}

let box: Sandbox;
let skills: string;
let project: string;

function put(path: string, text: string): string {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text, 'utf8');
  return path;
}

/** Ships a generated file in a pack folder of the temporary skills folder. */
function ship(pack: string, host: 'claude' | 'codex', file: string, text: string): string {
  return put(join(skills, `nexus-${pack}`, 'references', 'agents', host, file), text);
}

/** Installs a copy in the temporary project. */
function install(host: 'claude' | 'codex', file: string, text: string): string {
  return put(join(project, host === 'claude' ? '.claude/agents' : '.codex/agents', file), text);
}

/** Makes the project's agent folder of a host exist (a project that uses the host has it, empty or not). */
function useHost(...hosts: Array<'claude' | 'codex'>): void {
  for (const host of hosts) mkdirSync(join(project, host === 'claude' ? '.claude/agents' : '.codex/agents'), { recursive: true });
}

function entry(report: Report, host: string, file: string) {
  const found = report.files.find((f) => f.host === host && f.file === file);
  assert.ok(found, `${host}/${file} is not in the report`);
  return found;
}

function runCli(...args: string[]) {
  return spawnScript(join(skills, 'nexus', 'scripts', 'agent-check.mts'), args);
}

beforeEach(() => {
  box = new Sandbox('nexus-agent-check-');
  skills = box.path('skills');
  project = box.path('project');
  mkdirSync(project, { recursive: true });
  mkdirSync(join(skills, 'nexus', 'scripts'), { recursive: true });
  copyFileSync(SOURCE, join(skills, 'nexus', 'scripts', 'agent-check.mts'));
});

afterEach(() => box.cleanup());

describe('markerVersion', () => {
  test('reads the Claude Code marker after the frontmatter', () => {
    assert.equal(markerVersion(claudeFile('builder', 15)), 15);
  });

  test('reads the Codex marker on the first line', () => {
    assert.equal(markerVersion(codexFile('builder', 7)), 7);
  });

  test('a file without a marker has no version', () => {
    assert.equal(markerVersion('---\nname: x\n---\nBody.\n'), null);
  });

  test('a marker form quoted further down in the text is not read', () => {
    const quoted = `${'line\n'.repeat(60)}<!-- nexus-agent builder v9 · quoted -->\n`;
    assert.equal(markerVersion(quoted), null);
  });

  test('the placeholder form in a contract is not a marker', () => {
    assert.equal(markerVersion('<!-- nexus-agent <role> v<n> · ... -->\n'), null);
  });

  test('a marker whose version is followed by more than digits is not a marker (v15x)', () => {
    assert.equal(markerVersion('# nexus-agent builder v15x · x\n'), null);
    assert.equal(markerVersion('<!-- nexus-agent builder v15x · x -->\n'), null);
  });

  test('a long version number is read as a number', () => {
    assert.equal(markerVersion('# nexus-agent builder v120 · x\n'), 120);
  });
});

describe('states of an installed copy', () => {
  test('missing: no installed file', () => {
    ship('dev', 'claude', 'dev-builder.md', claudeFile('builder', 15));
    useHost('claude');
    const report = check(project, skills);
    assert.equal(entry(report, 'claude', 'dev-builder.md').state, 'missing');
    assert.equal(report.older, false);
  });

  test('up to date: the same bytes', () => {
    const text = claudeFile('builder', 15);
    ship('dev', 'claude', 'dev-builder.md', text);
    install('claude', 'dev-builder.md', text);
    const found = entry(check(project, skills), 'claude', 'dev-builder.md');
    assert.equal(found.state, 'up to date');
    assert.equal(found.installed_version, 15);
    assert.equal(found.generated_version, 15);
  });

  test('up to date: a link that resolves to the generated file', () => {
    const generated = ship('dev', 'claude', 'dev-builder.md', claudeFile('builder', 15));
    mkdirSync(join(project, '.claude', 'agents'), { recursive: true });
    symlinkSync(generated, join(project, '.claude', 'agents', 'dev-builder.md'));
    assert.equal(entry(check(project, skills), 'claude', 'dev-builder.md').state, 'up to date');
  });

  test('up to date: a relative link through another folder to the generated file', () => {
    ship('dev', 'claude', 'dev-builder.md', claudeFile('builder', 15));
    mkdirSync(join(project, '.claude', 'agents'), { recursive: true });
    mkdirSync(join(box.root, 'elsewhere'), { recursive: true });
    symlinkSync(join(skills, 'nexus-dev', 'references', 'agents', 'claude', 'dev-builder.md'), join(box.root, 'elsewhere', 'b.md'));
    symlinkSync(join('..', '..', '..', 'elsewhere', 'b.md'), join(project, '.claude', 'agents', 'dev-builder.md'));
    assert.equal(entry(check(project, skills), 'claude', 'dev-builder.md').state, 'up to date');
  });

  test('a link to nothing counts as missing', () => {
    ship('dev', 'claude', 'dev-builder.md', claudeFile('builder', 15));
    mkdirSync(join(project, '.claude', 'agents'), { recursive: true });
    symlinkSync(join(box.root, 'gone.md'), join(project, '.claude', 'agents', 'dev-builder.md'));
    assert.equal(entry(check(project, skills), 'claude', 'dev-builder.md').state, 'missing');
  });

  test('older version: the installed marker names a lower version', () => {
    ship('dev', 'claude', 'dev-builder.md', claudeFile('builder', 15));
    install('claude', 'dev-builder.md', claudeFile('builder', 6));
    const report = check(project, skills);
    const found = entry(report, 'claude', 'dev-builder.md');
    assert.equal(found.state, 'older version');
    assert.equal(found.installed_version, 6);
    assert.equal(found.generated_version, 15);
    assert.equal(report.older, true);
  });

  test('versions compare as numbers, not as text (v9 is older than v10)', () => {
    ship('dev', 'claude', 'dev-builder.md', claudeFile('builder', 10));
    install('claude', 'dev-builder.md', claudeFile('builder', 9));
    assert.equal(entry(check(project, skills), 'claude', 'dev-builder.md').state, 'older version');
  });

  test('newer version: the installed marker names a higher version', () => {
    ship('dev', 'claude', 'dev-builder.md', claudeFile('builder', 6));
    install('claude', 'dev-builder.md', claudeFile('builder', 15));
    const report = check(project, skills);
    assert.equal(entry(report, 'claude', 'dev-builder.md').state, 'newer version');
    assert.equal(report.older, false);
  });

  test('edited: the same version with different bytes', () => {
    ship('dev', 'claude', 'dev-builder.md', claudeFile('builder', 15));
    install('claude', 'dev-builder.md', claudeFile('builder', 15, 'Do the work, and also this.'));
    const report = check(project, skills);
    assert.equal(entry(report, 'claude', 'dev-builder.md').state, 'edited');
    assert.equal(report.older, false);
  });

  test('no marker: a file of the same name without a marker line', () => {
    ship('dev', 'claude', 'dev-builder.md', claudeFile('builder', 15));
    install('claude', 'dev-builder.md', '---\nname: dev-builder\n---\nMy own builder.\n');
    const found = entry(check(project, skills), 'claude', 'dev-builder.md');
    assert.equal(found.state, 'no marker');
    assert.equal(found.installed_version, null);
  });

  test('no marker: the name is a folder', () => {
    ship('dev', 'claude', 'dev-builder.md', claudeFile('builder', 15));
    mkdirSync(join(project, '.claude', 'agents', 'dev-builder.md'), { recursive: true });
    assert.equal(entry(check(project, skills), 'claude', 'dev-builder.md').state, 'no marker');
  });

  test('unreadable: an installed copy that cannot be read is listed and the run goes on', { skip: windowsSkip('posix-feature', 'it makes a file unreadable with file mode bits (chmod 000)') }, (t) => {
    if (process.getuid?.() === 0) return t.skip('root reads every file');
    ship('dev', 'claude', 'dev-builder.md', claudeFile('builder', 15));
    ship('dev', 'claude', 'dev-slicer.md', claudeFile('slicer', 4));
    const locked = install('claude', 'dev-builder.md', claudeFile('builder', 6));
    install('claude', 'dev-slicer.md', claudeFile('slicer', 4));
    chmodSync(locked, 0o000);
    try {
      const report = check(project, skills);
      assert.equal(entry(report, 'claude', 'dev-builder.md').state, 'unreadable');
      assert.equal(entry(report, 'claude', 'dev-slicer.md').state, 'up to date');
      assert.equal(report.counts.unreadable, 1);
      assert.equal(report.older, false);
      const cli = runCli(project, '--fail-on-older');
      assert.equal(cli.code, 0, cli.stderr);
      assert.match(cli.stdout, /unreadable/);
    } finally {
      chmodSync(locked, 0o644);
    }
  });

  test('stateOf compares one pair of files', () => {
    const generated = ship('dev', 'claude', 'dev-builder.md', claudeFile('builder', 15));
    const installed = install('claude', 'dev-builder.md', claudeFile('builder', 14));
    assert.deepEqual(stateOf(generated, installed), { state: 'older version', installed_version: 14, generated_version: 15 });
  });
});

describe('Codex files', () => {
  test('the TOML marker is compared the same way', () => {
    ship('dev', 'codex', 'dev-builder.toml', codexFile('builder', 15));
    install('codex', 'dev-builder.toml', codexFile('builder', 6));
    const found = entry(check(project, skills), 'codex', 'dev-builder.toml');
    assert.equal(found.state, 'older version');
    assert.equal(found.installed, join(project, '.codex', 'agents', 'dev-builder.toml'));
  });

  test('a Codex file is not looked for under .claude/agents, nor a Claude file under .codex/agents', () => {
    const toml = codexFile('builder', 15);
    ship('dev', 'codex', 'dev-builder.toml', toml);
    install('claude', 'dev-builder.toml', toml);
    useHost('codex');
    assert.equal(entry(check(project, skills), 'codex', 'dev-builder.toml').state, 'missing');
  });

  test('one role in both hosts gets one row each', () => {
    ship('dev', 'claude', 'dev-builder.md', claudeFile('builder', 15));
    ship('dev', 'codex', 'dev-builder.toml', codexFile('builder', 15));
    install('claude', 'dev-builder.md', claudeFile('builder', 15));
    useHost('codex');
    const report = check(project, skills);
    assert.equal(entry(report, 'claude', 'dev-builder.md').state, 'up to date');
    assert.equal(entry(report, 'codex', 'dev-builder.toml').state, 'missing');
  });
});

describe('--host', () => {
  function both(): void {
    ship('dev', 'claude', 'dev-builder.md', claudeFile('builder', 15));
    ship('dev', 'codex', 'dev-builder.toml', codexFile('builder', 15));
    install('claude', 'dev-builder.md', claudeFile('builder', 6));
    install('codex', 'dev-builder.toml', codexFile('builder', 15));
  }

  test('--host codex checks only the Codex files', () => {
    both();
    const report = check(project, skills, 'codex');
    assert.deepEqual(report.files.map((f) => f.host), ['codex']);
    assert.equal(report.older, false);
    assert.deepEqual(report.skipped, []);
  });

  test('--host claude checks only the Claude Code files, and --fail-on-older sees only them', () => {
    both();
    const report = check(project, skills, 'claude');
    assert.deepEqual(report.files.map((f) => f.host), ['claude']);
    assert.equal(report.older, true);
    assert.equal(runCli(project, '--host', 'claude', '--fail-on-older').code, 1);
    assert.equal(runCli(project, '--host', 'codex', '--fail-on-older').code, 0);
  });

  test('--host names a host that has no folder in the project as skipped, and the other host is not named', () => {
    ship('dev', 'claude', 'dev-builder.md', claudeFile('builder', 15));
    ship('dev', 'codex', 'dev-builder.toml', codexFile('builder', 15));
    useHost('claude');
    const report = check(project, skills, 'codex');
    assert.deepEqual(report.files, []);
    assert.deepEqual(report.skipped, ['codex']);
  });

  test('--host is read before or after the folder, in the JSON too', () => {
    both();
    assert.equal(runCli('--host', 'codex', project, '--json').stdout, runCli(project, '--json', '--host', 'codex').stdout);
    assert.equal((JSON.parse(runCli(project, '--json', '--host', 'codex').stdout) as Report).files.length, 1);
  });

  test('a missing, unknown or repeated --host is refused', () => {
    assertRefused(runCli(project, '--host'), '--host');
    assertRefused(runCli(project, '--host', 'gemini'), '--host must be claude or codex');
    assertRefused(runCli(project, '--host', 'claude', '--host', 'codex'), '--host once');
  });

  test('parseArgs reads the host', () => {
    assert.deepEqual(parseArgs(['p', '--host', 'codex']), { project: 'p', json: false, failOnOlder: false, host: 'codex' });
    assert.equal(parseArgs(['p']).host, null);
  });
});

describe('a host the project does not use', () => {
  test('no .codex/agents folder: the Codex files are not checked and not listed', () => {
    ship('dev', 'claude', 'dev-builder.md', claudeFile('builder', 15));
    ship('dev', 'codex', 'dev-builder.toml', codexFile('builder', 15));
    install('claude', 'dev-builder.md', claudeFile('builder', 15));
    const report = check(project, skills);
    assert.deepEqual(report.files.map((f) => f.host), ['claude']);
    assert.deepEqual(report.skipped, ['codex']);
    assert.equal(report.counts.missing, 0);
  });

  test('no .claude/agents folder: the Claude files are skipped the same way', () => {
    ship('dev', 'claude', 'dev-builder.md', claudeFile('builder', 15));
    ship('dev', 'codex', 'dev-builder.toml', codexFile('builder', 15));
    install('codex', 'dev-builder.toml', codexFile('builder', 6));
    const report = check(project, skills);
    assert.deepEqual(report.files.map((f) => f.host), ['codex']);
    assert.deepEqual(report.skipped, ['claude']);
    assert.equal(report.older, true);
  });

  test('an empty folder is a host in use: its files are missing', () => {
    ship('dev', 'codex', 'dev-builder.toml', codexFile('builder', 15));
    useHost('codex');
    const report = check(project, skills);
    assert.equal(entry(report, 'codex', 'dev-builder.toml').state, 'missing');
    assert.deepEqual(report.skipped, []);
  });

  test('a file where the folder should be counts as no folder', () => {
    ship('dev', 'codex', 'dev-builder.toml', codexFile('builder', 15));
    put(join(project, '.codex', 'agents'), 'not a folder');
    assert.deepEqual(check(project, skills).skipped, ['codex']);
  });

  test('a link to a folder counts as the folder', () => {
    ship('dev', 'claude', 'dev-builder.md', claudeFile('builder', 15));
    mkdirSync(join(box.root, 'shared-agents'), { recursive: true });
    mkdirSync(join(project, '.claude'), { recursive: true });
    symlinkSync(join(box.root, 'shared-agents'), join(project, '.claude', 'agents'));
    assert.equal(entry(check(project, skills), 'claude', 'dev-builder.md').state, 'missing');
  });

  test('a host no pack ships files for is not named as skipped', () => {
    ship('dev', 'claude', 'dev-builder.md', claudeFile('builder', 15));
    install('claude', 'dev-builder.md', claudeFile('builder', 15));
    assert.deepEqual(check(project, skills).skipped, []);
    assert.equal(runCli(project).stdout.trimEnd().split('\n').at(-1), '1 file(s): 1 up to date');
  });

  test('both folders present: nothing is skipped', () => {
    useHost('claude', 'codex');
    assert.deepEqual(check(project, skills).skipped, []);
  });

  test('the text output names the skipped host in the count line', () => {
    ship('dev', 'claude', 'dev-builder.md', claudeFile('builder', 15));
    ship('dev', 'codex', 'dev-builder.toml', codexFile('builder', 15));
    install('claude', 'dev-builder.md', claudeFile('builder', 6));
    const result = runCli(project);
    assert.equal(result.code, 0, result.stderr);
    const lines = result.stdout.trimEnd().split('\n');
    assert.equal(lines.length, 3);
    assert.equal(lines[2], '1 file(s): 1 older version; skipped: codex (no .codex/agents)');
    assert.doesNotMatch(result.stdout, /\.toml/);
  });

  test('both hosts skipped: a line says so and exit is 0', () => {
    ship('dev', 'claude', 'dev-builder.md', claudeFile('builder', 15));
    ship('dev', 'codex', 'dev-builder.toml', codexFile('builder', 15));
    const result = runCli(project);
    assert.equal(result.code, 0);
    assert.match(result.stdout, /no agent folder in the project/);
    assert.match(result.stdout, /skipped: claude \(no \.claude\/agents\), codex \(no \.codex\/agents\)/);
  });

  test('--json lists the skipped hosts', () => {
    ship('dev', 'claude', 'dev-builder.md', claudeFile('builder', 15));
    ship('dev', 'codex', 'dev-builder.toml', codexFile('builder', 15));
    install('claude', 'dev-builder.md', claudeFile('builder', 15));
    assert.deepEqual((JSON.parse(runCli(project, '--json').stdout) as Report).skipped, ['codex']);
  });
});

describe('which files are checked', () => {
  test('every pack folder next to the core skill, in pack order', () => {
    ship('qa', 'claude', 'qa-reviewer.md', claudeFile('reviewer', 2));
    ship('dev', 'claude', 'dev-builder.md', claudeFile('builder', 15));
    ship('arch', 'claude', 'arch-reviewer.md', claudeFile('reviewer', 3));
    useHost('claude');
    const report = check(project, skills);
    assert.deepEqual(report.packs, ['arch', 'dev', 'qa']);
    assert.deepEqual(report.files.map((f) => `${f.pack}/${f.file}`), ['arch/arch-reviewer.md', 'dev/dev-builder.md', 'qa/qa-reviewer.md']);
  });

  test('an installed agent file that no pack ships is ignored', () => {
    ship('dev', 'claude', 'dev-builder.md', claudeFile('builder', 15));
    install('claude', 'my-agent.md', '---\nname: my-agent\n---\nNo marker here.\n');
    install('claude', 'old-planner.md', claudeFile('planner', 1));
    const report = check(project, skills);
    assert.deepEqual(report.files.map((f) => f.file), ['dev-builder.md']);
  });

  test('a generated file without a marker is not checked', () => {
    ship('dev', 'claude', 'notes.md', 'A file that is not a generated agent.\n');
    assert.deepEqual(check(project, skills).files, []);
  });

  test('a file with the wrong extension for its host is not checked', () => {
    ship('dev', 'claude', 'dev-builder.toml', codexFile('builder', 15));
    assert.deepEqual(check(project, skills).files, []);
  });

  test('a pack folder with no agents folder adds no rows; the core skill itself is not a pack', () => {
    mkdirSync(join(skills, 'nexus-ui', 'references'), { recursive: true });
    const report = check(project, skills);
    assert.deepEqual(report.files, []);
    assert.deepEqual(report.packs, ['ui']);
  });

  test('a folder whose name is not nexus-<pack> is not a pack', () => {
    put(join(skills, 'other-dev', 'references', 'agents', 'claude', 'dev-builder.md'), claudeFile('builder', 15));
    put(join(skills, 'nexus-', 'references', 'agents', 'claude', 'x.md'), claudeFile('builder', 15));
    assert.deepEqual(check(project, skills).packs, []);
  });

  test('the counts add up to the number of files', () => {
    ship('dev', 'claude', 'dev-builder.md', claudeFile('builder', 15));
    ship('dev', 'claude', 'dev-slicer.md', claudeFile('slicer', 4));
    ship('dev', 'claude', 'dev-reviewer.md', claudeFile('reviewer', 5));
    install('claude', 'dev-builder.md', claudeFile('builder', 6));
    install('claude', 'dev-slicer.md', claudeFile('slicer', 4));
    const { counts, files } = check(project, skills);
    assert.equal(counts['older version'], 1);
    assert.equal(counts['up to date'], 1);
    assert.equal(counts.missing, 1);
    assert.equal(Object.values(counts).reduce((a, b) => a + b, 0), files.length);
  });
});

describe('writes nothing', () => {
  test('a run leaves the skills folder and the project as they were', () => {
    ship('dev', 'claude', 'dev-builder.md', claudeFile('builder', 15));
    install('claude', 'dev-builder.md', claudeFile('builder', 6));
    const before = box.snapshot();
    assert.equal(runCli(project).code, 0);
    assert.deepEqual(box.snapshot(), before);
  });

  test('the source imports only Node built-ins and names no write or network call', () => {
    const source = readFileSync(SOURCE, 'utf8');
    for (const module of importedModules(source)) assert.ok(module.startsWith('node:'), `${module} is not a Node built-in`);
    assert.doesNotMatch(source, /writeFile|appendFile|rmSync|unlinkSync|mkdirSync|renameSync|copyFile|symlinkSync|child_process|fetch\(|node:https?|node:net/);
  });
});

describe('command line', () => {
  test('prints a table with one row per file and a count line, exit 0 even with an older copy', () => {
    ship('dev', 'claude', 'dev-builder.md', claudeFile('builder', 15));
    ship('dev', 'claude', 'dev-slicer.md', claudeFile('slicer', 4));
    install('claude', 'dev-builder.md', claudeFile('builder', 6));
    const result = runCli(project);
    assert.equal(result.code, 0, result.stderr);
    const lines = result.stdout.trimEnd().split('\n');
    assert.match(lines[0] as string, /^pack\s+host\s+file\s+state\s+installed\s+shipped$/);
    assert.match(lines[1] as string, /^dev\s+claude\s+dev-builder\.md\s+older version\s+v6\s+v15$/);
    assert.match(lines[2] as string, /^dev\s+claude\s+dev-slicer\.md\s+missing\s+-\s+v4$/);
    assert.equal(lines[3], '2 file(s): 1 missing, 1 older version');
  });

  test('--json prints one object with the files, the counts and the older flag', () => {
    ship('dev', 'claude', 'dev-builder.md', claudeFile('builder', 15));
    ship('dev', 'codex', 'dev-builder.toml', codexFile('builder', 15));
    install('claude', 'dev-builder.md', claudeFile('builder', 6));
    useHost('codex');
    const result = runCli(project, '--json');
    assert.equal(result.code, 0, result.stderr);
    assert.equal(result.stdout.trimEnd().split('\n').length, 1);
    const report = JSON.parse(result.stdout) as Report;
    assert.equal(report.project, project);
    assert.deepEqual(report.packs, ['dev']);
    assert.equal(report.older, true);
    assert.deepEqual(report.skipped, []);
    assert.equal(report.counts['older version'], 1);
    assert.equal(report.counts.missing, 1);
    assert.deepEqual(report.files.map((f) => [f.pack, f.host, f.file, f.state, f.installed_version, f.generated_version]), [
      ['dev', 'claude', 'dev-builder.md', 'older version', 6, 15],
      ['dev', 'codex', 'dev-builder.toml', 'missing', null, 15],
    ]);
  });

  test('--json with an argument order the other way round gives the same report', () => {
    ship('dev', 'claude', 'dev-builder.md', claudeFile('builder', 15));
    assert.equal(runCli('--json', project).stdout, runCli(project, '--json').stdout);
  });

  test('--fail-on-older exits 1 when a copy is older, and still prints the table', () => {
    ship('dev', 'claude', 'dev-builder.md', claudeFile('builder', 15));
    install('claude', 'dev-builder.md', claudeFile('builder', 6));
    const result = runCli(project, '--fail-on-older');
    assert.equal(result.code, 1);
    assert.match(result.stdout, /older version/);
    assert.equal(result.stderr, '');
  });

  test('--fail-on-older exits 0 for missing, edited, newer and no-marker copies', () => {
    ship('dev', 'claude', 'dev-builder.md', claudeFile('builder', 15));
    ship('dev', 'claude', 'dev-slicer.md', claudeFile('slicer', 4));
    ship('dev', 'claude', 'dev-reviewer.md', claudeFile('reviewer', 4));
    ship('dev', 'claude', 'dev-finisher.md', claudeFile('finisher', 4));
    install('claude', 'dev-builder.md', claudeFile('builder', 15, 'changed'));
    install('claude', 'dev-reviewer.md', claudeFile('reviewer', 9));
    install('claude', 'dev-finisher.md', 'no marker\n');
    const result = runCli(project, '--fail-on-older');
    assert.equal(result.code, 0, result.stdout);
  });

  test('--fail-on-older with --json exits 1 and prints the JSON', () => {
    ship('dev', 'claude', 'dev-builder.md', claudeFile('builder', 15));
    install('claude', 'dev-builder.md', claudeFile('builder', 6));
    const result = runCli(project, '--json', '--fail-on-older');
    assert.equal(result.code, 1);
    assert.equal((JSON.parse(result.stdout) as Report).older, true);
  });

  test('with no pack agent files it says so and exits 0', () => {
    const result = runCli(project);
    assert.equal(result.code, 0);
    assert.match(result.stdout, /no generated agent files found/);
    assert.equal((JSON.parse(runCli(project, '--json').stdout) as Report).files.length, 0);
  });

  test('the shipped files and the installed ones are found by path, wherever the script is called from', () => {
    ship('dev', 'claude', 'dev-builder.md', claudeFile('builder', 15));
    install('claude', 'dev-builder.md', claudeFile('builder', 15));
    const result = spawnScript(join(skills, 'nexus', 'scripts', 'agent-check.mts'), [project], { cwd: box.root });
    assert.match(result.stdout, /up to date/);
  });
});

describe('bad input', () => {
  test('no project folder', () => {
    assertRefused(runCli(), 'exactly one project folder', 'usage:');
  });

  test('two project folders', () => {
    assertRefused(runCli(project, project), 'exactly one project folder');
  });

  test('an unknown flag', () => {
    assertRefused(runCli(project, '--fix'), 'unknown argument: --fix');
  });

  test('a folder that does not exist', () => {
    assertRefused(runCli(box.path('nope')), 'not a folder');
  });

  test('a file instead of a folder', () => {
    const file = put(box.path('file.txt'), 'x');
    assertRefused(runCli(file), 'not a folder');
  });

  test('parseArgs reads both flags and the folder', () => {
    assert.deepEqual(parseArgs(['p', '--json', '--fail-on-older']), { project: 'p', json: true, failOnOlder: true, host: null });
    assert.throws(() => parseArgs([]), UsageError);
  });
});

describe('render', () => {
  test('columns line up and a state with no files is left out of the count line', () => {
    ship('dev', 'claude', 'dev-builder.md', claudeFile('builder', 15));
    ship('qa', 'claude', 'qa-reviewer.md', claudeFile('reviewer', 2));
    install('claude', 'dev-builder.md', claudeFile('builder', 15));
    const text = render(check(project, skills), false);
    const lines = text.trimEnd().split('\n');
    const column = (lines[0] as string).indexOf('state');
    assert.equal((lines[1] as string).indexOf('up to date'), column);
    assert.equal((lines[2] as string).indexOf('missing'), column);
    assert.equal(lines[3], '2 file(s): 1 missing, 1 up to date');
  });
});

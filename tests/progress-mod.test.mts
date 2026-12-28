// What the agent progress mod may do (SPEC-20261228-agent-progress, REQ-10 to REQ-13): the hooks and the engine calls
// that `claude plugin validate` lists for the module, and what the manifests of Claude Code and Codex declare.
//
// The validator type-checks the whole folder, so for this repository it prints over a thousand warnings. Each check
// therefore validates a temporary plugin folder that holds only the manifest, the mod's hooks file and the mod. That folder
// fails validation on paths it does not hold (outputStyles), so the exit code says nothing: only the module's `hooks:`
// and `calls:` lines are read, and a missing line is a failure.
// Run: scripts/run-tests --only progress-mod

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, test } from 'node:test';
import { stripVTControlCharacters } from 'node:util';

import { read, REPO, tempFolder } from './helpers/core.mts';
import { homeEnv, ON_WINDOWS } from './helpers/platform.mts';

const MANIFEST = '.claude-plugin/plugin.json';
const CODEX_MANIFEST = '.codex-plugin/plugin.json';
/** The hooks file both hosts read. */
const HOOKS = 'hooks/hooks.json';
const MODULE_FOLDER = 'hooks/progress';

interface Release {
  name: string;
  version: string;
}

interface Manifest extends Release {
  hooks?: string;
  skills?: string;
  userConfig?: Record<string, { type: string; default: unknown }>;
}

interface HooksFile {
  modules?: string[];
  hooks?: Record<string, unknown>;
}

function json<T>(path: string): T {
  assert.ok(existsSync(join(REPO, path)), `${path} does not exist`);
  return JSON.parse(read(join(REPO, path))) as T;
}

/** The hooks file the Claude Code manifest names, which is the one that names the mod. */
function modHooks(): HooksFile & { file: string; modules: string[] } {
  const { hooks: file } = json<Manifest>(MANIFEST);
  assert.ok(file, `${MANIFEST} names no hooks file`);
  const found = json<HooksFile>(file);
  assert.ok(found.modules, `${file} names no modules`);
  return { ...found, file, modules: found.modules };
}

/** The first Claude Code version that draws the mod's agent rows. */
const OLDEST = [2, 1, 326] as const;

interface Surface {
  hooks: string[];
  calls: string[];
}

/**
 * REQ-10: the mod draws and reads. A new entry here lets it do more on every user's machine.
 * `$.agent.list` is the one call SPEC-20261228-running-line AC-8 adds.
 */
const ALLOWED: Surface = {
  hooks: ['session.start', 'ui.render{component=AgentRow}', 'ui.render{component=AbovePrompt}'],
  calls: ['$.agent.list', '$.clock.every', '$.clock.now', '$.fs.read', '$.session.id', '$.session.root', '$.ui.invalidate', '$.ui.resolve'],
};

const claude = (args: string[], env?: NodeJS.ProcessEnv) =>
  spawnSync('claude', args, { encoding: 'utf8', env, timeout: 60_000 });

/**
 * Why the tests that need `claude` are skipped, or false when they run. `printed` is what `claude --version` wrote
 * (null: it did not start). Where the check is required nothing is skipped, so a missing program fails the tests.
 */
function skipReason(printed: string | null, isRequired: boolean): string | false {
  if (isRequired) return false;
  if (printed === null) return 'the claude program is not on PATH';
  const found = /(\d+)\.(\d+)\.(\d+)/.exec(printed);
  if (found === null) return false; // It runs; the check fails if it lists no hooks and calls.
  const version = found.slice(1).map(Number);
  const differs = version.findIndex((part, at) => part !== OLDEST[at]);
  const isOlder = differs !== -1 && version[differs]! < OLDEST[differs]!;
  return isOlder ? `claude ${found[0]} is older than ${OLDEST.join('.')}, the first version that draws agent rows` : false;
}

// The CI job on Linux installs Claude Code before the tests (.github/workflows/checks.yml).
const IS_REQUIRED = Boolean(process.env.CI) && !ON_WINDOWS;

function skipHere(): string | false {
  const run = claude(['--version']);
  return skipReason(run.error ? null : run.stdout, IS_REQUIRED);
}

/** The entries of the module's one `hooks:` or `calls:` line, without the validator's notes, sorted. */
function listed(output: string, module: string, kind: keyof Surface): string[] {
  const mark = `${module} ${kind}: `;
  const lines = stripVTControlCharacters(output).split('\n').filter((line) => line.includes(mark));
  assert.equal(lines.length, 1, `expected one "${mark}" line, found ${lines.length}:\n${output}`);
  const entries = lines[0]!.slice(lines[0]!.indexOf(mark) + mark.length).replace(/ \((?:via|default matcher key:) [^()]*\)/g, '');
  return entries.split(',').map((entry) => entry.trim()).sort();
}

interface Addition {
  after: string;
  code: string;
}

/** What the validator lists for a copy of the mod, with `addition` written into its source first. */
function surfaceOfCopy(addition?: Addition): Surface {
  const { file, modules } = modHooks();
  const module = modules[0]!;
  const temp = tempFolder('progress-mod-');
  try {
    const plugin = join(temp.path, 'plugin');
    for (const part of [MANIFEST, file, MODULE_FOLDER]) cpSync(join(REPO, part), join(plugin, part), { recursive: true });
    if (addition) {
      const path = join(plugin, dirname(file), module);
      const source = read(path);
      assert.ok(source.includes(addition.after), `${module} no longer holds ${JSON.stringify(addition.after)}`);
      writeFileSync(path, source.replace(addition.after, `${addition.after}${addition.code}\n`));
    }
    // A home folder of its own, so the settings of whoever runs the test do not take part.
    const env = { ...process.env, ...homeEnv(join(temp.path, 'home')), CLAUDE_CONFIG_DIR: undefined };
    const run = claude(['plugin', 'validate', plugin], env);
    assert.equal(run.error, undefined, `claude did not run: ${run.error?.message}`);
    const output = `${run.stdout}\n${run.stderr}`;
    return { hooks: listed(output, module, 'hooks'), calls: listed(output, module, 'calls') };
  } finally {
    temp.cleanup();
  }
}

function assertAllowed(found: Surface): void {
  assert.deepEqual(found, { hooks: [...ALLOWED.hooks].sort(), calls: [...ALLOWED.calls].sort() });
}

describe('the mod hooks and calls only what the allowlist holds', () => {
  const skip = skipHere();

  test('SPEC-20261228-agent-progress AC-9: the listed hooks and calls equal the allowlist', { skip }, () => {
    assertAllowed(surfaceOfCopy());
  });

  test('SPEC-20261228-agent-progress AC-9: an added tool.call hook fails the check', { skip }, () => {
    const found = surfaceOfCopy({
      after: 'export const register: Register = (on, options) => {\n',
      code: "  on('tool.call', ($, e, next) => next(e))",
    });
    assert.deepEqual(found.hooks, [...ALLOWED.hooks, 'tool.call'].sort());
    assert.throws(() => assertAllowed(found), assert.AssertionError);
  });

  test('SPEC-20261228-agent-progress AC-9: an added $.fs.write call fails the check', { skip }, () => {
    const found = surfaceOfCopy({
      after: 'const result = await next(e)\n',
      code: "    await $.fs.write('/tmp/progress-mod', '')",
    });
    assert.deepEqual(found.calls, [...ALLOWED.calls, '$.fs.write'].sort());
    assert.throws(() => assertAllowed(found), assert.AssertionError);
  });

  test('SPEC-20261228-agent-progress AC-9: a missing hooks or calls line is a failure', () => {
    for (const kind of ['hooks', 'calls'] as const) {
      assert.throws(() => listed('✘ Validation failed\n', './progress/register.tsx', kind), assert.AssertionError);
    }
  });

  test('SPEC-20261228-agent-progress AC-9: the tests are skipped only without a claude that can run the check', () => {
    const at = (version: string) => skipReason(`${version} (Claude Code)\n`, false);
    assert.match(String(skipReason(null, false)), /not on PATH/);
    assert.match(String(at('2.1.325')), /older than 2\.1\.326/);
    assert.match(String(at('2.0.999')), /older than/);
    assert.equal(at('2.1.326'), false);
    assert.equal(at('2.2.0'), false);
    assert.equal(at('10.0.0'), false);
    assert.equal(skipReason(null, true), false);
    assert.equal(skipReason('2.1.325 (Claude Code)\n', true), false);
  });
});

describe('the manifests of the mod', () => {
  // SPEC-20261228-running-line AC-8: `agent_line`, on by default.
  test('SPEC-20261228-agent-progress AC-10: plugin.json declares the three options, on by default', () => {
    const { userConfig } = json<Manifest>(MANIFEST);
    const declared = Object.entries(userConfig ?? {}).map(([name, option]) => [name, option.type, option.default]);
    assert.deepEqual(declared.sort(), [
      ['agent_line', 'boolean', true],
      ['agent_rows', 'boolean', true],
      ['stage_line', 'boolean', true],
    ]);
  });

  test('SPEC-20261228-agent-progress AC-10: plugin.json points to a hooks file of its own with one module', () => {
    assert.equal(json<Manifest>(MANIFEST).hooks, './hooks/claude.json');
    const { file, modules, hooks } = modHooks();
    assert.equal(modules.length, 1);
    assert.ok(existsSync(join(REPO, dirname(file), modules[0]!)), `${modules[0]} is not there`);
    // Claude Code 2.1.200 logs a load error for a hooks file without the object.
    assert.deepEqual(hooks, {});
  });

  test('SPEC-20261228-agent-progress AC-10: hooks.json holds only its description and its command hooks', () => {
    assert.deepEqual(Object.keys(json<HooksFile>(HOOKS)).sort(), ['description', 'hooks']);
  });
});

/** Claude Code reads one manifest and Codex the other, so both have to name the same release. */
function assertSameRelease(claudeCode: Release, codex: Release): void {
  for (const key of ['name', 'version'] as const) {
    assert.equal(
      codex[key],
      claudeCode[key],
      `${CODEX_MANIFEST} has ${key} "${codex[key]}" and ${MANIFEST} has "${claudeCode[key]}": change both files together`,
    );
  }
}

describe('the manifest Codex reads', () => {
  test('SPEC-20261228-agent-progress AC-11: it names the skills and hooks.json, and both are there', () => {
    const { skills, hooks } = json<Manifest>(CODEX_MANIFEST);
    assert.deepEqual({ skills, hooks }, { skills: './skills', hooks: `./${HOOKS}` });
    for (const path of [skills!, hooks!]) assert.ok(existsSync(join(REPO, path)), `${path} does not exist`);
  });

  test('SPEC-20261228-agent-progress AC-11: no hooks file it names holds modules', () => {
    // Codex 0.180.0 drops a whole hooks file that has the key, and the guard with it.
    const { hooks } = json<Manifest>(CODEX_MANIFEST);
    assert.ok(hooks, `${CODEX_MANIFEST} names no hooks file`);
    assert.ok(!('modules' in json<HooksFile>(hooks)), `${hooks} holds modules`);
  });

  test('SPEC-20261228-agent-progress AC-11: its name and version equal those of the Claude Code manifest', () => {
    assertSameRelease(json<Manifest>(MANIFEST), json<Manifest>(CODEX_MANIFEST));
  });

  test('SPEC-20261228-agent-progress AC-11: a manifest of another version or name fails the check', () => {
    const release = { name: 'nexus', version: '1.0.0' };
    assert.doesNotThrow(() => assertSameRelease(release, { ...release }));
    for (const other of [{ ...release, version: '1.0.1' }, { ...release, name: 'other' }]) {
      assert.throws(() => assertSameRelease(release, other), /change both files together/);
    }
  });
});

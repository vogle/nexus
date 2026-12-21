// Tests for scripts/render-agents, scripts/check-names and scripts/check-private-names.
//
// Each test copies skills/, packs.json, scripts/ and agents/ (when present) into a temporary folder, changes the copy,
// and runs the script there, so the real tree is never touched.
// Run: node --test tests/scripts.test.mts

import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import { windowsSkip } from './helpers/platform.mts';
import { AGENTS, REPO, sandboxed, skillText, type Run, type Sandbox } from './helpers/scripts.mts';

const output = (run: Run): string => run.stdout + run.stderr;

describe('render-agents', { concurrency: true }, () => {
  test('a clean tree is up to date', () =>
    sandboxed(async (sb) => {
      const result = await sb.run('render-agents', ['--check']);
      assert.equal(result.status, 0, output(result));
    }));

  test('dotfiles and folders in the generated dirs are not orphans', () =>
    sandboxed(async (sb) => {
      sb.write(`${AGENTS}/claude/.hidden.md`, 'x');
      mkdirSync(sb.path(`${AGENTS}/codex/sub.toml`));
      assert.equal((await sb.run('render-agents', ['--check'])).status, 0);
      assert.equal((await sb.run('render-agents')).status, 0);
      assert.ok(sb.exists(`${AGENTS}/claude/.hidden.md`));
      assert.ok(statSync(sb.path(`${AGENTS}/codex/sub.toml`)).isDirectory());
    }));

  test('a removed source leaves an orphan', () =>
    sandboxed(async (sb) => {
      sb.remove(`${AGENTS}/finisher.md`);
      const result = await sb.run('render-agents', ['--check']);
      assert.equal(result.status, 1);
      assert.match(result.stdout, /orphaned: skills\/nexus-dev\/references\/agents\/claude\/dev-finisher\.md/);
    }));

  test('a missing root agent is out of date', () =>
    sandboxed(async (sb) => {
      sb.remove('agents/dev-builder.md');
      const result = await sb.run('render-agents', ['--check']);
      assert.equal(result.status, 1);
      assert.match(result.stdout, /out of date: agents\/dev-builder\.md/);
    }));

  test('an extra root agent is an orphan', () =>
    sandboxed(async (sb) => {
      sb.write('agents/dev-ghost.md', 'x');
      const result = await sb.run('render-agents', ['--check']);
      assert.equal(result.status, 1);
      assert.match(result.stdout, /orphaned: agents\/dev-ghost\.md/);
    }));

  test('dotfiles and folders in the root agents are not orphans', () =>
    sandboxed(async (sb) => {
      assert.equal((await sb.run('render-agents')).status, 0);
      sb.write('agents/.hidden.md', 'x');
      mkdirSync(sb.path('agents/sub.md'));
      assert.equal((await sb.run('render-agents', ['--check'])).status, 0);
      assert.equal((await sb.run('render-agents')).status, 0);
      assert.ok(sb.exists('agents/.hidden.md'));
    }));

  test('a root file without the marker survives a plain run', () =>
    sandboxed(async (sb) => {
      sb.write('agents/README.md', '# Notes written by hand\n');
      const check = await sb.run('render-agents', ['--check']);
      assert.equal(check.status, 1);
      assert.match(check.stdout, /orphaned: agents\/README\.md/);
      const result = await sb.run('render-agents');
      assert.equal(result.status, 0, output(result));
      assert.ok(sb.exists('agents/README.md'));
      assert.match(result.stdout, /left in place/);
      assert.match(result.stdout, /agents\/README\.md/);
      assert.doesNotMatch(result.stdout, /removed: agents\/README\.md/);
    }));

  test('a generated-looking root orphan is removed by a plain run', () =>
    sandboxed(async (sb) => {
      const copy = sb.read('agents/dev-builder.md');
      assert.ok(copy.includes('<!-- nexus-agent builder v'));
      sb.write('agents/dev-ghost.md', copy);
      const result = await sb.run('render-agents');
      assert.equal(result.status, 0, output(result));
      assert.match(result.stdout, /removed: agents\/dev-ghost\.md/);
      assert.ok(!sb.exists('agents/dev-ghost.md'));
      assert.ok(sb.exists('agents/dev-builder.md'));
    }));

  test('a .md file in a root agents subfolder is an orphan', () =>
    sandboxed(async (sb) => {
      sb.write('agents/x/y.md', 'x');
      sb.write('agents/.hidden/z.md', 'x');
      const result = await sb.run('render-agents', ['--check']);
      assert.equal(result.status, 1);
      assert.match(result.stdout, /orphaned: agents\/x\/y\.md/);
      assert.doesNotMatch(result.stdout, /z\.md/);
      assert.equal((await sb.run('render-agents')).status, 0);
      assert.ok(sb.exists('agents/x/y.md'));
    }));

  test('a Codex agent also names the Codex plugin cache', () =>
    sandboxed(async (sb) => {
      assert.equal((await sb.run('render-agents')).status, 0);
      const text = sb.read(`${AGENTS}/codex/dev-builder.toml`);
      assert.ok(text.includes('`.agents/skills/nexus-dev/`'));
      assert.ok(text.includes('plugins/cache/vogle/nexus/'));
      assert.ok(!sb.read(`${AGENTS}/claude/dev-builder.md`).includes('plugins/cache'));
    }));

  test('a root agent names the plugin skill folder', () =>
    sandboxed(async (sb) => {
      assert.equal((await sb.run('render-agents')).status, 0);
      const pluginPath = '`${CLAUDE_PLUGIN_ROOT}/skills/nexus-dev/`';
      const root = sb.read('agents/dev-builder.md');
      const local = sb.read(`${AGENTS}/claude/dev-builder.md`);
      assert.ok(root.includes(`from the nexus-dev skill folder (${pluginPath}): `));
      assert.ok(!local.includes('${CLAUDE_PLUGIN_ROOT}'));
      const rest = (text: string): string[] => text.split('\n').filter((line) => !line.startsWith('Read these files first'));
      assert.deepEqual(rest(root), rest(local));
    }));

  test('two skills cannot produce the same agent name', () =>
    sandboxed(async (sb) => {
      sb.copyDevSkill('nexus-dev-extra');
      const entry = { name: 'nexus:dev-extra', path: 'skills/nexus-dev-extra' };
      sb.editPack('dev', (pack) => ({ ...pack, skills: { ...pack.skills, extra: entry } }));
      const result = await sb.run('render-agents', ['--check']);
      assert.equal(result.status, 2);
      assert.match(result.stderr, /is also produced by/);
    }));

  test('the name must match the pack and the role', () =>
    sandboxed(async (sb) => {
      const text = sb.read(`${AGENTS}/builder.md`).replace('name: dev-builder', 'name: nexus-builder');
      sb.write(`${AGENTS}/builder.md`, text);
      const result = await sb.run('render-agents', ['--check']);
      assert.equal(result.status, 2);
      assert.match(result.stderr, /name must be dev-builder/);
    }));

  test('a skill folder listed by no pack is refused', () =>
    sandboxed(async (sb) => {
      sb.copyDevSkill('nexus-dev-extra');
      const result = await sb.run('render-agents', ['--check']);
      assert.equal(result.status, 2);
      assert.match(result.stderr, /error: skills\/nexus-dev-extra: /);
      assert.match(result.stderr, /packs\.json/);
      assert.doesNotMatch(result.stderr, /is also produced by/);
    }));

  test('the pack comes from packs.json', () =>
    sandboxed(async (sb) => {
      const flow = sb.json('packs.json').packs.dev?.skills.flow;
      sb.editPack('dev', (pack) => ({ ...pack, skills: {} }));
      sb.editPack('qa', (pack) => ({ ...pack, skills: { ...pack.skills, 'dev-flow': flow } }));
      const result = await sb.run('render-agents', ['--check']);
      assert.equal(result.status, 2);
      assert.match(result.stderr, /name must be qa-builder/);
    }));

  test('Codex model names in the agent sources are checked', () =>
    sandboxed(async (sb) => {
      sb.write('no-codex/models_cache.json', JSON.stringify({ models: [] }));
      const result = await sb.run('render-agents', ['--check']);
      assert.equal(result.status, 0, output(result));
      assert.match(result.stderr, new RegExp(`^warning: .* used at (?:\\S+, )*${AGENTS}/[a-z]+\\.md:[0-9]+`, 'm'));
    }));

  test('a missing packs.json is refused', () =>
    sandboxed(async (sb) => {
      sb.remove('packs.json');
      const result = await sb.run('render-agents', ['--check']);
      assert.equal(result.status, 2);
      assert.match(result.stderr, /error: packs\.json: missing/);
    }));

  test('a packs.json that is not JSON is refused', () =>
    sandboxed(async (sb) => {
      sb.write('packs.json', '{');
      const result = await sb.run('render-agents', ['--check']);
      assert.equal(result.status, 2);
      assert.match(result.stderr, /error: packs\.json: /);
    }));

  test('a bad argument is a usage error', () =>
    sandboxed(async (sb) => {
      const result = await sb.run('render-agents', ['--nope']);
      assert.equal(result.status, 2);
      assert.equal(result.stderr, 'usage: scripts/render-agents [--check]\n');
    }));

  test('a plain run writes every output again, identical to the committed ones', () =>
    sandboxed(async (sb) => {
      for (const rel of ['agents', `${AGENTS}/claude`, `${AGENTS}/codex`]) sb.remove(rel);
      const result = await sb.run('render-agents');
      assert.equal(result.status, 0, output(result));
      assert.match(result.stdout, /\d+ sources, [1-9]\d* stale, 0 orphaned/);
      for (const rel of ['agents/dev-builder.md', `${AGENTS}/claude/dev-builder.md`, `${AGENTS}/codex/dev-builder.toml`]) {
        assert.equal(sb.read(rel), readFileSync(`${REPO}/${rel}`, 'utf8'), rel);
      }
    }));

  test('the extensionless command runs the TypeScript script, also through a symlink', { skip: windowsSkip('dev-tool', 'it runs the shell wrapper scripts/render-agents through a symbolic link, which Windows cannot start') }, () =>
    sandboxed(async (sb) => {
      const direct = await sb.runCommand('render-agents', ['--check']);
      assert.equal(direct.status, 0, output(direct));
      assert.match(direct.stdout, /\d+ sources, 0 stale, 0 orphaned/);
      symlinkSync(sb.path('scripts/render-agents'), sb.path('linked-render-agents'));
      const linked = await sb.runCommand('render-agents', ['--check'], { command: sb.path('linked-render-agents') });
      assert.equal(linked.status, 0, output(linked));
      assert.equal(linked.stdout, direct.stdout);
    }));
});

describe('check-names', { concurrency: true }, () => {
  const assertError = async (sb: Sandbox, text: string): Promise<void> => {
    const result = await sb.run('check-names');
    assert.equal(result.status, 1, output(result));
    assert.ok(result.stderr.includes(text), `${text}\n${result.stderr}`);
  };

  // A SKILL.md under skills/<folder>, listed under the dev pack; the folder defaults to the name with : as -.
  const addDevSkill = (sb: Sandbox, name: string, folder = name.replaceAll(':', '-')): void => {
    sb.write(`skills/${folder}/SKILL.md`, skillText(name));
    const entry = { name, path: `skills/${folder}` };
    sb.editPack('dev', (pack) => ({ ...pack, skills: { ...pack.skills, [name]: entry } }));
  };

  test('the listed name differs from the SKILL.md', () =>
    sandboxed(async (sb) => {
      sb.write('skills/nexus-dev-extra/SKILL.md', skillText('nexus:dev-other'));
      const entry = { name: 'nexus:dev-extra', path: 'skills/nexus-dev-extra' };
      sb.editPack('dev', (pack) => ({ ...pack, skills: { ...pack.skills, extra: entry } }));
      await assertError(sb, 'names nexus:dev-extra, but its SKILL.md says nexus:dev-other');
    }));

  test('a listed path outside the skills folder', () =>
    sandboxed(async (sb) => {
      sb.write('elsewhere/nexus-dev-extra/SKILL.md', skillText('nexus:dev-extra'));
      const entry = { name: 'nexus:dev-extra', path: 'elsewhere/nexus-dev-extra' };
      sb.editPack('dev', (pack) => ({ ...pack, skills: { ...pack.skills, extra: entry } }));
      await assertError(sb, 'path elsewhere/nexus-dev-extra must be skills/<folder>');
    }));

  test('a clean tree passes', () =>
    sandboxed(async (sb) => {
      const result = await sb.run('check-names');
      assert.equal(result.status, 0, result.stderr);
      assert.match(result.stdout, /^\d+ skills, \d+ packs with an entry skill, 0 errors\n$/);
    }));

  test('a listed skill with the pack prefix passes', () =>
    sandboxed(async (sb) => {
      addDevSkill(sb, 'nexus:dev-extra');
      const result = await sb.run('check-names');
      assert.equal(result.status, 0, result.stderr);
    }));

  test('a skill without the nexus prefix', () =>
    sandboxed(async (sb) => {
      addDevSkill(sb, 'review');
      await assertError(sb, 'skills/review/SKILL.md: name review must be nexus:dev or nexus:dev-<skill>');
    }));

  test('a skill of an unknown pack', () =>
    sandboxed(async (sb) => {
      addDevSkill(sb, 'nexus:qa');
      await assertError(sb, 'skills/nexus-qa/SKILL.md: name nexus:qa must be nexus:dev or nexus:dev-<skill>');
    }));

  test('a repeated pack name', () =>
    sandboxed(async (sb) => {
      addDevSkill(sb, 'nexus:dev-dev');
      await assertError(sb, 'name nexus:dev-dev must be nexus:dev or nexus:dev-<skill>');
    }));

  test('the hub name outside the core pack', () =>
    sandboxed(async (sb) => {
      addDevSkill(sb, 'nexus', 'nexus-hub');
      await assertError(sb, 'skills/nexus-hub/SKILL.md: name nexus must be nexus:dev or nexus:dev-<skill>');
    }));

  test('the folder must be the name with dashes', () =>
    sandboxed(async (sb) => {
      addDevSkill(sb, 'nexus:dev-extra', 'dev-extra');
      await assertError(sb, 'skills/dev-extra/SKILL.md: folder dev-extra must be nexus-dev-extra');
    }));

  test('a skill missing from packs.json', () =>
    sandboxed(async (sb) => {
      sb.write('skills/nexus-dev-extra/SKILL.md', skillText('nexus:dev-extra'));
      await assertError(sb, 'skills/nexus-dev-extra/SKILL.md: not listed in packs.json');
    }));

  test('a quoted name is read without the quotes', () =>
    sandboxed(async (sb) => {
      const text = sb.read('skills/nexus-dev/SKILL.md').replace('name: nexus:dev\n', 'name: "nexus:dev"\n');
      assert.ok(text.includes('name: "nexus:dev"\n'));
      sb.write('skills/nexus-dev/SKILL.md', text);
      assert.equal((await sb.run('check-names')).status, 0);
    }));

  test('a missing packs.json', () =>
    sandboxed(async (sb) => {
      sb.remove('packs.json');
      await assertError(sb, 'packs.json: missing');
    }));

  test('a packs.json that is not JSON', () =>
    sandboxed(async (sb) => {
      sb.write('packs.json', '{');
      let expected = '';
      try {
        JSON.parse('{');
      } catch (error) {
        expected = `packs.json: ${(error as Error).message}`;
      }
      await assertError(sb, expected);
    }));

  test('packs is not an object', () =>
    sandboxed(async (sb) => {
      sb.write('packs.json', '{"packs": []}');
      await assertError(sb, 'packs.json: packs must be an object of pack objects');
    }));

  test('a malformed skills value does not crash', () =>
    sandboxed(async (sb) => {
      sb.editPack('qa', (pack) => ({ ...pack, skills: [] }));
      await assertError(sb, 'packs.json: pack qa: skills must be an object');
    }));

  test('a skill entry without a path', () =>
    sandboxed(async (sb) => {
      sb.editPack('qa', (pack) => ({ ...pack, skills: { flow: { name: 'qa' } } }));
      await assertError(sb, 'pack qa: skill flow needs a string name and a safe relative path');
    }));

  test('a skill path outside the repository', () =>
    sandboxed(async (sb) => {
      sb.editPack('qa', (pack) => ({ ...pack, skills: { flow: { name: 'qa', path: '../outside/qa' } } }));
      await assertError(sb, 'pack qa: skill flow needs a string name and a safe relative path');
    }));

  test('a catalog row for a missing pack', () =>
    sandboxed(async (sb) => {
      const catalog = 'skills/nexus/references/packs.md';
      const text = sb.read(catalog);
      const row = '| `dev` | `nexus:dev` |';
      assert.ok(text.includes(row));
      sb.write(catalog, text.replace(row, `${row}\n| \`zz\` | \`nexus:zz\` | x | x |\n${row}`));
      const result = await sb.run('check-names');
      assert.equal(result.status, 1);
      assert.ok(result.stderr.includes('row for pack zz, which has no entry skill'));
      assert.ok(result.stderr.includes('pack dev has more than one row'));
    }));

  test('a catalog missing a pack', () =>
    sandboxed(async (sb) => {
      const catalog = 'skills/nexus/references/packs.md';
      const lines = sb.read(catalog).split('\n').filter((line) => !line.startsWith('| `dev` |'));
      sb.write(catalog, lines.join('\n'));
      await assertError(sb, 'no row for pack dev (entry skill nexus:dev)');
    }));

  test('an argument is a usage error', () =>
    sandboxed(async (sb) => {
      const result = await sb.run('check-names', ['extra']);
      assert.equal(result.status, 2);
      assert.equal(result.stderr, 'usage: scripts/check-names\n');
    }));

  test('the extensionless command runs the TypeScript script', { skip: windowsSkip('dev-tool', 'it runs the shell wrapper scripts/check-names, which Windows cannot start') }, () =>
    sandboxed(async (sb) => {
      const result = await sb.runCommand('check-names');
      assert.equal(result.status, 0, output(result));
      assert.match(result.stdout, /, 0 errors\n$/);
    }));
});

describe('check-private-names', { concurrency: true }, () => {
  // A sandbox that is a git repository with a list of one name, "Acme Pilot".
  const withList = (body: (sb: Sandbox) => Promise<void>): Promise<void> =>
    sandboxed(async (sb) => {
      assert.equal((await sb.git('init', '-q')).status, 0);
      sb.write('.git/info/private-names', '# test list\nAcme Pilot\n');
      await body(sb);
    });

  const stage = async (sb: Sandbox, path: string, text: string): Promise<void> => {
    sb.write(path, text);
    assert.equal((await sb.git('add', path)).status, 0);
  };

  const assertStagedHit = async (sb: Sandbox, hit: string): Promise<void> => {
    const result = await sb.run('check-private-names', ['--staged']);
    assert.equal(result.status, 1, output(result));
    assert.ok(result.stderr.includes(hit), `${hit}\n${result.stderr}`);
  };

  test('text with a name fails', () =>
    withList(async (sb) => {
      const result = await sb.run('check-private-names', ['--text'], { input: 'tested on acme pilot today\n' });
      assert.equal(result.status, 1);
      assert.ok(result.stderr.includes('stdin:1: Acme Pilot'));
    }));

  test('commit message comment lines are skipped', () =>
    withList(async (sb) => {
      const message = sb.write('msg', 'feat: add a thing\n# Acme Pilot\n');
      assert.equal((await sb.run('check-private-names', ['--message', message])).status, 0);
    }));

  test('staged lines under skills are checked', () =>
    withList(async (sb) => {
      await stage(sb, 'skills/nexus-dev/note.md', 'Used by Acme Pilot.\n');
      await assertStagedHit(sb, 'skills/nexus-dev/note.md:1: Acme Pilot');
    }));

  test('staged lines in packs.json are checked', () =>
    withList(async (sb) => {
      await stage(sb, 'packs.json', '{\n  "description": "for Acme Pilot"\n}\n');
      await assertStagedHit(sb, 'packs.json:2: Acme Pilot');
    }));

  test('staged lines under the root agents are checked', () =>
    withList(async (sb) => {
      await stage(sb, 'agents/dev-note.md', 'Used by Acme Pilot.\n');
      await assertStagedHit(sb, 'agents/dev-note.md:1: Acme Pilot');
    }));

  test('staged lines under .claude-plugin are checked', () =>
    withList(async (sb) => {
      await stage(sb, '.claude-plugin/plugin.json', '{\n  "description": "for Acme Pilot"\n}\n');
      await assertStagedHit(sb, '.claude-plugin/plugin.json:2: Acme Pilot');
    }));

  test('staged lines anywhere that ships are checked', () =>
    withList(async (sb) => {
      // The marketplace installs the whole repository, so every path but the design notes ships.
      for (const path of ['evals/case/prompt.md', 'hooks/hooks.json', 'README.md', 'THIRD_PARTY_NOTICES', 'new/file.txt']) {
        await stage(sb, path, 'Used by Acme Pilot.\n');
        await assertStagedHit(sb, `${path}:1: Acme Pilot`);
        assert.equal((await sb.git('rm', '-q', '--cached', path)).status, 0);
      }
    }));

  test('a path with a space is named plainly', () =>
    withList(async (sb) => {
      await stage(sb, 'with space.md', 'Used by Acme Pilot.\n');
      const result = await sb.run('check-private-names', ['--staged']);
      assert.ok(result.stderr.includes('with space.md:1: Acme Pilot'), result.stderr);
    }));

  test('a root design file is checked now that the notes live in docs', () =>
    withList(async (sb) => {
      await stage(sb, 'Nexus_Design.md', 'Used by Acme Pilot.\n');
      await assertStagedHit(sb, 'Nexus_Design.md:1: Acme Pilot');
    }));

  test('staged lines under docs are checked now that the repository is public', () =>
    withList(async (sb) => {
      await stage(sb, 'docs/note.md', 'Used by Acme Pilot.\n');
      await assertStagedHit(sb, 'docs/note.md:1: Acme Pilot');
    }));

  test('no list skips', () =>
    withList(async (sb) => {
      sb.remove('.git/info/private-names');
      const result = await sb.run('check-private-names', ['--text'], { input: 'Acme Pilot\n' });
      assert.equal(result.status, 0);
      assert.ok(result.stderr.includes('no name list'));
    }));

  test('a text file is read and its lines numbered', () =>
    withList(async (sb) => {
      sb.write('body.md', 'clean\nsecond line\nthe ACME PILOT again\n');
      const result = await sb.run('check-private-names', ['--text', 'body.md']);
      assert.equal(result.status, 1);
      assert.ok(result.stderr.includes('body.md:3: Acme Pilot'));
    }));

  test('a clean text exits 0 and says nothing', () =>
    withList(async (sb) => {
      const result = await sb.run('check-private-names', ['--text'], { input: 'nothing to hide\n' });
      assert.equal(result.status, 0);
      assert.equal(output(result), '');
    }));

  test('a file that cannot be read is a usage error', { skip: windowsSkip('dev-tool', 'it runs scripts/check-private-names, whose message names the unreadable path as the Windows system resolves it') }, () =>
    withList(async (sb) => {
      const result = await sb.run('check-private-names', ['--text', 'missing.md']);
      assert.equal(result.status, 2);
      assert.equal(result.stderr, "check-private-names: [Errno 2] No such file or directory: 'missing.md'\n");
    }));

  test('wrong arguments are a usage error', () =>
    withList(async (sb) => {
      for (const args of [[], ['--staged', 'x'], ['--message'], ['--bogus']]) {
        const result = await sb.run('check-private-names', args);
        assert.equal(result.status, 2, args.join(' '));
        assert.equal(result.stderr, 'check-private-names: usage: check-private-names --staged | --message FILE | --text [FILE]\n');
      }
    }));

  test('a staged file that is not valid UTF-8 is a usage error', () =>
    withList(async (sb) => {
      writeFileSync(sb.path('latin1.txt'), Buffer.from([0x66, 0xff, 0x0a]));
      assert.equal((await sb.git('add', 'latin1.txt')).status, 0);
      const result = await sb.run('check-private-names', ['--staged']);
      assert.equal(result.status, 2, output(result));
      assert.match(result.stderr, /^check-private-names: .+\n$/);
    }));

  test('a --text or --message file that is not valid UTF-8 is a usage error', () =>
    withList(async (sb) => {
      writeFileSync(sb.path('bad.txt'), Buffer.from([0xff, 0xfe, 0x20, 0x62, 0x61, 0x64]));
      for (const mode of ['--text', '--message']) {
        const result = await sb.run('check-private-names', [mode, 'bad.txt']);
        assert.equal(result.status, 2, `${mode}: ${output(result)}`);
        assert.match(result.stderr, /^check-private-names: .+\n$/);
      }
    }));

  test('a non-ASCII staged path is named unquoted', () =>
    withList(async (sb) => {
      await stage(sb, '한글/노트.md', 'Used by Acme Pilot.\n');
      await assertStagedHit(sb, '한글/노트.md:1: Acme Pilot');
    }));

  test('the extensionless command is what the git hooks call', { skip: windowsSkip('dev-tool', 'it runs the shell wrapper scripts/check-private-names that the git hooks call, which Windows cannot start') }, () =>
    withList(async (sb) => {
      await stage(sb, 'a.md', 'Used by Acme Pilot.\n');
      const result = await sb.runCommand('check-private-names', ['--staged']);
      assert.equal(result.status, 1, output(result));
      assert.ok(result.stderr.includes('a.md:1: Acme Pilot'));
    }));
});

describe('typecheck', () => {
  test('the wrapper exists, is executable and names the pinned packages', { skip: windowsSkip('posix-feature', 'it checks the executable bit of scripts/typecheck, a file mode that a Windows checkout does not have') }, () => {
    const path = `${REPO}/scripts/typecheck`;
    assert.ok((statSync(path).mode & 0o111) !== 0, 'scripts/typecheck is not executable');
    const text = readFileSync(path, 'utf8');
    assert.ok(text.startsWith('#!/bin/sh\n'));
    assert.ok(text.includes('typescript@5'));
    assert.ok(text.includes('@types/node@22'));
    assert.ok(text.includes('tsc -p tsconfig.json'));
  });
});

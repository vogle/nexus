// Tests for the settings commands of the core skill's session state script, skills/nexus/scripts/state.mjs:
// install-statusline, uninstall-statusline and attribution. They run the script as a process in a throw-away
// project, with a throw-away home folder.
// Run: node --test tests/state-settings.test.mts

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { read, SESSION, STATUSLINE, StateEnv, writeText } from './helpers/core.mts';
import { portable, windowsSkip } from './helpers/platform.mts';

const NERD_LEAD = '\u{F018C}'; // Nerd Font md-compass_outline

type Json = Record<string, any>;

let env: StateEnv;
beforeEach(() => {
  env = new StateEnv();
});
afterEach(() => {
  env.cleanup();
});

const settings = (name = 'settings.local.json'): string => join(env.root, '.claude', name);
const writeJson = (path: string, data: unknown): void => writeText(path, `${JSON.stringify(data, null, 4)}\n`);
const readJson = (path: string): Json => JSON.parse(read(path)) as Json;
const json = (stdout: string): Json => JSON.parse(stdout) as Json;

describe('install-statusline and uninstall-statusline', () => {
  // Runs an installed status line command the way Claude Code does: with the session JSON on standard input.
  const render = (command: string): string => {
    const result = spawnSync('sh', ['-c', command], {
      input: JSON.stringify({ session_id: SESSION }),
      cwd: env.root,
      env: env.colorEnv(false),
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  };
  const installedCommand = (): string => readJson(settings()).statusLine.command as string;

  test('the installed command runs the wrapped line, then the Nexus line', () => {
    const wrapped = 'read -r json; case $json in *session_id*) echo first;; esac\necho second; exit 0';
    writeJson(settings('settings.json'), { statusLine: { type: 'command', command: wrapped } });
    assert.equal(env.runState(['install-statusline']).status, 0);
    env.setState('--pack', 'dev', '--stage', 'plan');
    assert.equal(render(installedCommand()), 'first\nsecond\n🧭 DEV · PLAN\n');
  });

  test('icons follow a wrapped status line that uses Nerd Font', () => {
    const script = join(env.home, 'line.sh');
    writeText(script, `echo '${NERD_LEAD} mine'\n`);
    writeJson(settings('settings.json'), { statusLine: { type: 'command', command: `sh ${portable(script)}` } });
    const dry = json(env.runState(['install-statusline', '--dry-run']).stdout);
    assert.deepEqual([dry.icons, dry.suggested_icons], ['nerd', 'nerd']);
    env.runState(['install-statusline', '--icons', 'emoji']);
    assert.ok(installedCommand().includes("nexus_icons='emoji'"));
    const changed = json(env.runState(['install-statusline', '--icons', 'nerd']).stdout);
    assert.deepEqual([changed.action, changed.was], ['icons-changed', 'emoji']);
    env.setState('--pack', 'dev', '--stage', 'plan');
    assert.equal(render(installedCommand()), `${NERD_LEAD} mine\n${NERD_LEAD} DEV · PLAN\n`);
    assert.equal(env.runState(['install-statusline', '--icons', 'fancy']).status, 2);
  });

  test('the wrapped line still shows without the script', () => {
    writeJson(settings('settings.json'), { statusLine: { type: 'command', command: 'echo mine' } });
    env.runState(['install-statusline']);
    const broken = installedCommand().replace('statusline.sh', 'missing.sh');
    assert.equal(render(broken), 'mine\n');
  });

  test('install uses the project option', () => {
    const sub = join(env.root, 'sub');
    mkdirSync(sub);
    const result = env.runState(['install-statusline'], sub);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(existsSync(join(sub, '.claude', 'settings.local.json')));
    assert.equal(existsSync(settings()), false);
  });

  test('a symlinked settings file stays a symlink', { skip: windowsSkip('posix-feature', 'it makes a symbolic link, which needs extra rights on Windows') }, () => {
    const real = join(env.root, 'dot', 'real.json');
    writeJson(real, { theme: 'dark' });
    mkdirSync(join(env.root, '.claude'), { recursive: true });
    symlinkSync(real, settings());
    const dry = json(env.runState(['install-statusline', '--dry-run']).stdout);
    assert.deepEqual([dry.settings_target, dry.outside_project], [realpathSync(real), false]);
    env.runState(['install-statusline']);
    assert.ok(lstatSync(settings()).isSymbolicLink());
    assert.ok('statusLine' in readJson(real));
  });

  test('settings outside the project need --allow-outside', { skip: windowsSkip('posix-feature', 'it makes a symbolic link, which needs extra rights on Windows') }, () => {
    const outside = env.inTemp('outside');
    const claude = join(env.root, '.claude');
    for (const name of ['file link', 'folder link']) {
      rmSync(outside, { recursive: true, force: true });
      rmSync(claude, { recursive: true, force: true });
      mkdirSync(outside);
      writeFileSync(join(outside, 'settings.local.json'), '{"theme": "dark"}\n');
      if (name === 'file link') {
        mkdirSync(claude);
        symlinkSync(join(outside, 'settings.local.json'), settings());
      } else {
        symlinkSync(outside, claude, 'dir');
      }
      const dry = json(env.runState(['install-statusline', '--dry-run']).stdout);
      assert.equal(dry.outside_project, true, name);
      const refused = env.runState(['install-statusline']);
      assert.equal(refused.status, 1, name);
      assert.ok(refused.stderr.includes('--allow-outside'), name);
      assert.equal(read(join(outside, 'settings.local.json')), '{"theme": "dark"}\n');
      assert.equal(env.runState(['install-statusline', '--allow-outside']).status, 0, name);
      assert.ok('statusLine' in readJson(join(outside, 'settings.local.json')), name);
    }
  });

  test('install wraps the project status line and uninstall restores it', () => {
    const other = { type: 'command', command: 'other-statusline', refreshInterval: 10 };
    writeJson(settings('settings.json'), { statusLine: other });
    writeJson(settings(), { permissions: { allow: [] } });
    const dry = env.runState(['install-statusline', '--dry-run']);
    assert.equal(dry.status, 0, dry.stderr);
    assert.ok(!('statusLine' in readJson(settings())));
    assert.equal(env.runState(['install-statusline']).status, 0);
    const local = readJson(settings());
    assert.deepEqual(Object.keys(local), ['permissions', 'statusLine']);
    assert.ok(local.statusLine.command.includes('other-statusline'));
    assert.equal(local.statusLine.refreshInterval, 10);
    assert.ok(read(settings()).includes('    "permissions"'));
    assert.equal(existsSync(join(env.root, '.nexus')), false);
    assert.equal(json(env.runState(['install-statusline']).stdout).action, 'already-installed');
    assert.equal(env.runState(['uninstall-statusline']).status, 0);
    assert.ok(!('statusLine' in readJson(settings())));
  });

  test('uninstall puts back a local status line', () => {
    const mine = { type: 'command', command: 'my-line', padding: 1 };
    writeJson(settings(), { statusLine: mine });
    env.runState(['install-statusline']);
    env.runState(['uninstall-statusline']);
    assert.deepEqual(readJson(settings()).statusLine, mine);
  });

  test('the data folder gets a copy the command points at', () => {
    const data = env.inTemp('plugin-data', 'nexus');
    const result = env.runState(['install-statusline', '--data', data]);
    assert.equal(result.status, 0, result.stderr);
    const copy = join(data, 'statusline.sh');
    assert.deepEqual(readFileSync(copy), readFileSync(STATUSLINE));
    assert.equal(json(result.stdout).statusline_copy, copy);
    const command = installedCommand();
    assert.ok(command.includes(`S='${copy}'`));
    assert.ok(!command.includes(STATUSLINE));
    env.setState('--pack', 'dev', '--stage', 'plan');
    assert.equal(render(command), '🧭 DEV · PLAN\n');
  });

  test('install replaces a symlinked copy without following it', { skip: windowsSkip('posix-feature', 'it makes a symbolic link, which needs extra rights on Windows') }, () => {
    const data = env.inTemp('data');
    mkdirSync(data);
    const outside = env.inTemp('outside.sh');
    writeText(outside, '# not ours\n');
    const copy = join(data, 'statusline.sh');
    symlinkSync(outside, copy);
    assert.equal(env.runState(['install-statusline', '--data', data]).status, 0);
    assert.equal(read(outside), '# not ours\n');
    assert.equal(lstatSync(copy).isSymbolicLink(), false);
    assert.deepEqual(readFileSync(copy), readFileSync(STATUSLINE));
  });

  test('an empty --data points at the skill script', () => {
    const result = env.runState(['install-statusline', '--data', '']);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(installedCommand().includes(`S='${STATUSLINE}'`));
    assert.ok(!('statusline_copy' in json(result.stdout)));
    assert.equal(existsSync(join(env.root, 'statusline.sh')), false);
  });

  test('a dry run with --data copies nothing', () => {
    const data = env.inTemp('plugin-data');
    const result = env.runState(['install-statusline', '--data', data, '--dry-run']);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(json(result.stdout).statusLine.command.includes(`S='${join(data, 'statusline.sh')}'`));
    assert.equal(existsSync(data), false);
    assert.equal(existsSync(settings()), false);
  });

  test('a broken settings file is not written', () => {
    writeText(settings(), '{ broken');
    const result = env.runState(['install-statusline']);
    assert.equal(result.status, 1);
    assert.equal(read(settings()), '{ broken');
  });
});

describe('attribution (reads and writes only the `attribution` key of a project settings file)', () => {
  const attribution = (...args: string[]) => env.runState(['attribution', ...args]);
  const attributionJson = (...args: string[]): Json => {
    const result = attribution(...args);
    assert.equal(result.status, 0, result.stderr);
    return json(result.stdout);
  };

  test('without a mode it reports each file', () => {
    writeJson(join(env.home, '.claude', 'settings.json'), { attribution: false, theme: 'dark' });
    writeJson(settings('settings.json'), { attribution: { pr: 'Drafted with help' } });
    const result = attribution();
    assert.equal(result.status, 0, result.stderr);
    const shown = json(result.stdout);
    assert.equal(shown.action, 'show');
    assert.deepEqual(shown.current, { local: null, project: { pr: 'Drafted with help' }, user: false });
    assert.deepEqual(shown.legacy, { local: null, project: null, user: null });
    assert.equal(existsSync(settings()), false);
  });

  test('the deprecated setting is reported too', () => {
    writeJson(settings(), { includeCoAuthoredBy: false });
    const shown = attributionJson();
    assert.equal(shown.current.local, null);
    assert.equal(shown.legacy.local, false);
  });

  test('off writes empty texts and keeps other keys', () => {
    writeJson(settings(), { permissions: { allow: [] } });
    const result = attribution('--mode', 'off');
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(readJson(settings()), { permissions: { allow: [] }, attribution: { commit: '', pr: '', sessionUrl: false } });
    assert.ok(read(settings()).includes('    "permissions"'));
    assert.equal(json(result.stdout).action, 'set');
  });

  test('custom writes only the texts given', () => {
    const result = attribution('--mode', 'custom', '--pr', 'Drafted with AI help', '--scope', 'project');
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(readJson(settings('settings.json')), { attribution: { pr: 'Drafted with AI help' } });
    assert.equal(existsSync(settings()), false);
  });

  test('custom needs a text and texts need custom', () => {
    assert.equal(attribution('--mode', 'custom').status, 2);
    assert.equal(attribution('--mode', 'off', '--commit', 'x').status, 2);
    assert.equal(attribution('--mode', 'loud').status, 2);
    assert.equal(attribution('--mode', 'off', '--scope', 'user').status, 2);
    assert.equal(attribution('--commit', 'x').status, 2);
    assert.equal(existsSync(settings()), false);
  });

  test('an empty custom text is written as given', () => {
    attributionJson('--mode', 'custom', '--commit', '');
    assert.deepEqual(readJson(settings()), { attribution: { commit: '' } });
  });

  test('default removes the key', () => {
    writeJson(settings(), { attribution: false, theme: 'dark' });
    assert.equal(attributionJson('--mode', 'default').action, 'remove');
    assert.deepEqual(readJson(settings()), { theme: 'dark' });
    assert.equal(attributionJson('--mode', 'default').action, 'unchanged');
  });

  test('default removes a null key', () => {
    writeJson(settings(), { attribution: null, theme: 'dark' });
    assert.equal(attributionJson('--mode', 'default').action, 'remove');
    assert.deepEqual(readJson(settings()), { theme: 'dark' });
  });

  test('a dry run writes nothing', () => {
    writeJson(settings(), { theme: 'dark' });
    const dry = attributionJson('--mode', 'off', '--dry-run');
    assert.equal(dry.dry_run, true);
    assert.deepEqual(dry.attribution, { commit: '', pr: '', sessionUrl: false });
    assert.deepEqual(readJson(settings()), { theme: 'dark' });
  });

  test('a settings file that is not JSON is left alone', () => {
    writeText(settings(), '{ not json');
    const result = attribution('--mode', 'off');
    assert.equal(result.status, 1);
    assert.equal(read(settings()), '{ not json');
  });

  test('an invalid user settings file stops every write', () => {
    writeText(join(env.home, '.claude', 'settings.json'), '{ not json');
    const result = attribution('--mode', 'off');
    assert.equal(result.status, 1);
    assert.ok(result.stderr.includes('not valid JSON'));
    assert.equal(existsSync(settings()), false);
  });

  test('a symlinked .claude folder inside the project is written through', { skip: windowsSkip('posix-feature', 'it makes a symbolic link, which needs extra rights on Windows') }, () => {
    const real = join(env.root, 'dot');
    mkdirSync(real);
    symlinkSync(real, join(env.root, '.claude'), 'dir');
    const result = attributionJson('--mode', 'off');
    assert.equal(result.settings_target, realpathSync(real) + '/settings.local.json');
    assert.equal(result.outside_project, false);
    assert.ok('attribution' in readJson(join(real, 'settings.local.json')));
  });

  test('settings outside the project need --allow-outside', { skip: windowsSkip('posix-feature', 'it makes a symbolic link, which needs extra rights on Windows') }, () => {
    const outside = env.inTemp('outside');
    mkdirSync(outside);
    writeFileSync(join(outside, 'settings.json'), '{"theme": "dark"}\n');
    mkdirSync(join(env.root, '.claude'), { recursive: true });
    symlinkSync(join(outside, 'settings.json'), settings());
    const refused = attribution('--mode', 'off');
    assert.equal(refused.status, 1);
    assert.ok(refused.stderr.includes('--allow-outside'));
    assert.equal(read(join(outside, 'settings.json')), '{"theme": "dark"}\n');
    assert.equal(attribution('--mode', 'off', '--allow-outside').status, 0);
    assert.ok(lstatSync(settings()).isSymbolicLink());
    assert.ok('attribution' in readJson(join(outside, 'settings.json')));
  });
});

// Tests for the core skill's session state: skills/nexus/scripts/state.mjs, the `set`, `clear`, `show` and `list`
// commands and the live session id. The status line is in statusline.test.mts and the settings commands
// (install-statusline, uninstall-statusline, attribution) in state-settings.test.mts.
//
// The script is a command line program that works on files, environment variables and git, so the tests run it as a
// process in a throw-away project; only the argument parser, which is exported, is also called in-process.
// Run: node --test tests/state.test.mts

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { pathToFileURL } from 'node:url';

import { parseArgs } from '../skills/nexus/scripts/state.mjs';
import { windowsSkip } from './helpers/platform.mts';
import { LIVE_SESSION, SESSION, STATE, STATUSLINE, StateEnv, read, writeText } from './helpers/core.mts';

let env: StateEnv;
beforeEach(() => {
  env = new StateEnv();
});
afterEach(() => {
  env.cleanup();
});

const names = (folder: string): string[] => readdirSync(folder).sort();
const jsonLines = (stdout: string): Array<Record<string, any>> =>
  stdout.split('\n').filter(Boolean).map((line) => JSON.parse(line) as Record<string, any>);
const ago = (seconds: number): number => Date.now() / 1000 - seconds;
const isRoot = process.getuid?.() === 0;

describe('set, clear and list', () => {
  test('set writes the state, the line file and an ignoring folder', () => {
    const result = env.setState('--pack', 'dev', '--stage', 'build', '--title', 'Add retries', '--done', '1', '--total', '3', '--unit', 'slices');
    assert.equal(result.status, 0, result.stderr);
    const state = env.readState();
    assert.deepEqual([state.pack, state.stage, state.title], ['dev', 'build', 'Add retries']);
    assert.deepEqual(state.progress, { done: 1, total: 3, unit: 'slices' });
    assert.equal(state.branch, 'main');
    const lines = read(env.stateFile('line')).split('\n');
    assert.equal(lines.length, 9); // eight values, each ended by a newline
    const [expires, ...values] = lines.slice(0, 8);
    assert.ok(Number(expires) > Date.now() / 1000 + 11 * 3600);
    assert.deepEqual(values, ['main', '', 'DEV', 'BUILD', 'Add retries', '1/3 slices', '']);
    assert.ok(read(join(env.root, '.nexus', '.local', '.gitignore')).includes('*'));
  });

  test('the project option is used, not the environment', () => {
    env.setState('--pack', 'dev', '--stage', 'plan');
    assert.ok(existsSync(env.stateFile()));
    assert.equal(existsSync('/somewhere/else'), false);
  });

  test('the same stage keeps progress and a new stage drops it', () => {
    env.setState('--pack', 'dev', '--stage', 'build', '--title', 'T', '--done', '1', '--total', '3', '--unit', 'slices', '--checks', 'pass');
    env.setState('--pack', 'dev', '--stage', 'build', '--note', 'slow test');
    let state = env.readState();
    assert.deepEqual([state.progress.done, state.checks, state.note], [1, 'pass', 'slow test']);
    env.setState('--pack', 'dev', '--stage', 'review');
    state = env.readState();
    assert.equal(state.title, 'T');
    assert.ok(!('progress' in state));
    assert.ok(!('checks' in state));
  });

  test('another pack starts fresh', () => {
    env.setState('--pack', 'dev', '--stage', 'build', '--title', 'Code');
    env.setState('--pack', 'blog', '--stage', 'draft');
    assert.ok(!('title' in env.readState()));
  });

  test('an unfilled session records nothing', () => {
    for (const session of ['${CLAUDE_SESSION_ID}', '']) {
      const result = env.runState(['set', '--session', session, '--pack', 'dev', '--stage', 'plan']);
      assert.equal(result.status, 0, result.stderr);
      assert.ok(result.stdout.includes('nothing recorded'), JSON.stringify(session));
    }
    assert.equal(existsSync(join(env.root, '.nexus')), false);
  });

  test('bad input is a usage error', () => {
    const cases = [
      ['--session', '../escape', '--pack', 'dev', '--stage', 'plan'],
      ['--session', SESSION, '--pack', 'Dev', '--stage', 'plan'],
      ['--session', SESSION, '--pack', 'dev', '--stage', 'build', '--done', '1'],
      ['--session', SESSION, '--pack', 'dev', '--stage', 'build', '--done', '4', '--total', '3', '--unit', 'slices'],
      ['--session', SESSION, '--pack', 'dev', '--stage', 'build', '--checks', 'maybe'],
      ['--session', SESSION, '--pack', 'dev', '--stage', 'build', '--colour', 'red'],
    ];
    for (const args of cases) assert.equal(env.runState(['set', ...args]).status, 2, args.join(' '));
    assert.equal(existsSync(env.stateFile()), false);
  });

  test('control and format characters are removed', () => {
    env.setState('--pack', 'dev', '--stage', 'plan', '--title', 'bad\x1b[31m\ntitle‮');
    assert.equal(env.readState().title, 'bad [31m title');
  });

  test('clear removes the state of the matching pack only', () => {
    env.setState('--pack', 'dev', '--stage', 'plan');
    env.runState(['clear', '--session', SESSION, '--pack', 'blog']);
    assert.ok(existsSync(env.stateFile()));
    env.runState(['clear', '--session', SESSION, '--pack', 'dev']);
    assert.equal(existsSync(env.stateFile()), false);
    assert.equal(existsSync(env.stateFile('line')), false);
  });

  test('set with --data replaces a different copy', () => {
    const data = env.inTemp('data');
    writeText(join(data, 'statusline.sh'), '# an older statusline.sh\n');
    const result = env.setState('--pack', 'dev', '--stage', 'plan', '--data', data);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(readFileSync(join(data, 'statusline.sh')), readFileSync(STATUSLINE));
  });

  test('set with --data leaves an identical copy alone', () => {
    const copy = join(env.inTemp('data'), 'statusline.sh');
    writeText(copy, '');
    writeFileSync(copy, readFileSync(STATUSLINE));
    const old = ago(3600);
    utimesSync(copy, old, old);
    assert.equal(env.setState('--pack', 'dev', '--stage', 'plan', '--data', env.inTemp('data')).status, 0);
    assert.equal(Math.floor(statSync(copy).mtimeMs / 1000), Math.floor(old));
  });

  test('set with --data never creates a copy or fails on one', () => {
    const data = env.inTemp('data');
    const file = env.inTemp('file');
    writeText(file, 'x');
    const cases: Array<[string, () => string]> = [
      ['missing folder', () => data],
      ['empty folder', () => (mkdirSync(data), data)],
      ['data is a file', () => file],
    ];
    for (const [name, prepare] of cases) {
      const result = env.setState('--pack', 'dev', '--stage', 'plan', '--data', prepare());
      assert.equal(result.status, 0, `${name}: ${result.stderr}`);
      assert.ok(existsSync(env.stateFile()), name);
    }
    assert.equal(existsSync(join(data, 'statusline.sh')), false);
    assert.equal(read(file), 'x');
  });

  test('set with --data keeps an old copy it cannot replace', { skip: windowsSkip('posix-feature', 'it makes a file unwritable with file mode bits') || (isRoot && 'needs a non-root user') }, () => {
    const data = join(env.root, 'data');
    writeText(join(data, 'statusline.sh'), 'old\n');
    chmodSync(data, 0o555);
    try {
      const result = env.setState('--pack', 'dev', '--stage', 'plan', '--data', data);
      assert.equal(result.status, 0, result.stderr);
      assert.equal(read(join(data, 'statusline.sh')), 'old\n');
    } finally {
      chmodSync(data, 0o755);
    }
  });

  test('set with --data does not follow a symlinked copy', () => {
    const data = env.inTemp('data');
    mkdirSync(data);
    const outside = env.inTemp('outside.sh');
    writeText(outside, '# not ours\n');
    symlinkSync(outside, join(data, 'statusline.sh'));
    assert.equal(env.setState('--pack', 'dev', '--stage', 'plan', '--data', data).status, 0);
    assert.equal(read(outside), '# not ours\n');
    assert.ok(lstatSync(join(data, 'statusline.sh')).isSymbolicLink());
  });

  test('clear accepts and ignores --data', () => {
    env.setState('--pack', 'dev', '--stage', 'plan');
    const result = env.runState(['clear', '--session', SESSION, '--pack', 'dev', '--data', 'x']);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(existsSync(env.stateFile()), false);
    assert.equal(existsSync(join(env.root, 'x')), false);
  });

  test('parallel sets in one session all succeed', async () => {
    const exits = await Promise.all(
      Array.from({ length: 12 }, (_, n) =>
        new Promise<number | null>((resolve) => {
          const child = spawn(
            process.execPath,
            [STATE, 'set', '--session', SESSION, '--pack', 'dev', '--stage', 'build', '--note', String(n), '--project', env.root],
            { env: env.env, stdio: 'ignore' },
          );
          child.on('exit', resolve);
        }),
      ),
    );
    assert.deepEqual(exits, Array(12).fill(0));
    assert.deepEqual(names(join(env.stateFile(), '..')), [`${SESSION}.json`, `${SESSION}.line`]);
  });

  test('symlinked state folders are refused', () => {
    const outside = env.inTemp('outside');
    mkdirSync(outside);
    const victim = join(outside, 'old.json');
    writeFileSync(victim, '{}');
    const old = ago(30 * 24 * 3600);
    utimesSync(victim, old, old);
    const nexus = join(env.root, '.nexus');
    for (const link of [nexus, join(nexus, '.local', 'state')]) {
      rmSync(nexus, { recursive: true, force: true });
      mkdirSync(join(link, '..'), { recursive: true });
      symlinkSync(outside, link, 'dir');
      const result = env.setState('--pack', 'dev', '--stage', 'plan');
      assert.equal(result.status, 1, link);
      assert.ok(result.stderr.includes('not a real folder'), link);
      assert.deepEqual(names(outside), ['old.json']);
    }
  });

  test('a symlinked .gitignore is not followed', () => {
    const target = env.inTemp('planted');
    const local = join(env.root, '.nexus', '.local');
    mkdirSync(local, { recursive: true });
    symlinkSync(target, join(local, '.gitignore'));
    assert.equal(env.setState('--pack', 'dev', '--stage', 'plan').status, 0);
    assert.equal(existsSync(target), false);
  });

  test('prune removes only old state files', () => {
    env.setState('--pack', 'dev', '--stage', 'plan');
    const folder = join(env.stateFile(), '..');
    const old = ago(30 * 24 * 3600);
    for (const name of ['aaa.json', 'aaa.line', 'keep.txt']) {
      writeFileSync(join(folder, name), 'x');
      utimesSync(join(folder, name), old, old);
    }
    env.setState('--pack', 'dev', '--stage', 'plan');
    assert.deepEqual(names(folder), ['keep.txt', `${SESSION}.json`, `${SESSION}.line`].sort());
  });

  test('list shows the sessions newest first', () => {
    // "0000-older" sorts before the other id, so a list in file order would put it first.
    env.runState(['set', '--session', '0000-older', '--pack', 'dev', '--stage', 'plan']);
    env.setState('--pack', 'blog', '--stage', 'draft');
    const older = env.stateFile('json', '0000-older');
    const state = JSON.parse(read(older)) as Record<string, unknown>;
    state.updated_at = new Date(Date.now() - 10 * 60 * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
    writeFileSync(older, JSON.stringify(state));
    const rows = jsonLines(env.runState(['list']).stdout);
    assert.deepEqual(rows.map((row) => row.session), [SESSION, '0000-older']);
    assert.ok(rows[1]?.age_minutes >= 10);
  });
});

describe('the live session id (CLAUDE_CODE_SESSION_ID, when set and valid, wins over --session)', () => {
  const withLive = (value = LIVE_SESSION): void => env.withEnv({ CLAUDE_CODE_SESSION_ID: value });

  test('list marks the row of the live session', () => {
    env.runState(['set', '--session', SESSION, '--pack', 'dev', '--stage', 'plan']);
    withLive();
    env.setState('--pack', 'dev', '--stage', 'build');
    const marks = Object.fromEntries(jsonLines(env.runState(['list']).stdout).map((row) => [row.session, row.this_session ?? false]));
    assert.deepEqual(marks, { [LIVE_SESSION]: true, [SESSION]: false });
  });

  test('list marks nothing without a valid live id', () => {
    env.setState('--pack', 'dev', '--stage', 'plan');
    for (const value of [undefined, '../escape']) {
      env.withEnv({ CLAUDE_CODE_SESSION_ID: value });
      const rows = jsonLines(env.runState(['list']).stdout);
      assert.ok(rows.length > 0);
      assert.ok(!rows.some((row) => row.this_session), String(value));
    }
  });

  test('the live id wins over a stale session argument', () => {
    withLive();
    const result = env.setState('--pack', 'dev', '--stage', 'plan');
    assert.equal(result.status, 0, result.stderr);
    assert.ok(existsSync(env.stateFile('json', LIVE_SESSION)));
    assert.ok(existsSync(env.stateFile('line', LIVE_SESSION)));
    assert.equal(existsSync(env.stateFile()), false);
    assert.equal(result.stdout, '');
  });

  test('the live id alone works without the session argument', () => {
    withLive();
    const result = env.runState(['set', '--pack', 'dev', '--stage', 'plan']);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(existsSync(env.stateFile('json', LIVE_SESSION)));
  });

  test('the live id wins over an unfilled placeholder', () => {
    withLive();
    const result = env.runState(['set', '--session', '${CLAUDE_SESSION_ID}', '--pack', 'dev', '--stage', 'plan']);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(existsSync(env.stateFile('json', LIVE_SESSION)));
  });

  test('an invalid live id falls back to the session argument', () => {
    for (const bad of ['../escape', 'has space', 'x'.repeat(129)]) {
      withLive(bad);
      const result = env.setState('--pack', 'dev', '--stage', 'plan');
      assert.equal(result.status, 0, result.stderr);
      assert.ok(existsSync(env.stateFile()), bad);
      rmSync(env.stateFile());
      rmSync(env.stateFile('line'));
    }
  });

  test('an invalid live id without the argument is a usage error', () => {
    withLive('../escape');
    assert.equal(env.runState(['set', '--pack', 'dev', '--stage', 'plan']).status, 2);
  });

  test('no live id and no argument is a usage error', () => {
    for (const command of [['set', '--pack', 'dev', '--stage', 'plan'], ['clear'], ['show']]) {
      const result = env.runState(command);
      assert.equal(result.status, 2, command.join(' '));
      assert.ok(result.stderr.includes('needs --session'), command.join(' '));
    }
  });

  test('the live id is not a substitute for the other required flags', () => {
    withLive();
    const result = env.runState(['set', '--pack', 'dev']);
    assert.equal(result.status, 2);
    assert.ok(result.stderr.includes('needs --stage'));
  });

  test('clear uses the live id', () => {
    withLive();
    env.setState('--pack', 'dev', '--stage', 'plan');
    assert.ok(existsSync(env.stateFile('json', LIVE_SESSION)));
    const result = env.runState(['clear', '--session', SESSION, '--pack', 'dev']);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(existsSync(env.stateFile('json', LIVE_SESSION)), false);
    assert.equal(existsSync(env.stateFile('line', LIVE_SESSION)), false);
  });

  test('clear without the argument uses the live id', () => {
    withLive();
    env.runState(['set', '--pack', 'dev', '--stage', 'plan']);
    assert.equal(env.runState(['clear']).status, 0);
    assert.equal(existsSync(env.stateFile('json', LIVE_SESSION)), false);
  });

  test('show uses the live id and says where it came from', () => {
    withLive();
    env.setState('--pack', 'dev', '--stage', 'plan', '--title', 'T');
    const shown = JSON.parse(env.runState(['show', '--session', SESSION]).stdout) as Record<string, unknown>;
    assert.deepEqual([shown.pack, shown.title], ['dev', 'T']);
    assert.deepEqual([shown.session_from, shown.session_given], ['env', SESSION]);
  });

  test('show does not flag a matching or absent argument', () => {
    withLive();
    env.runState(['set', '--pack', 'dev', '--stage', 'plan']);
    for (const args of [['--session', LIVE_SESSION], []]) {
      const shown = JSON.parse(env.runState(['show', ...args]).stdout) as Record<string, unknown>;
      assert.ok(!('session_from' in shown), args.join(' '));
      assert.ok(!('session_given' in shown), args.join(' '));
    }
  });

  test('show with the argument alone is unchanged', () => {
    env.setState('--pack', 'dev', '--stage', 'plan');
    const shown = JSON.parse(env.runState(['show', '--session', SESSION]).stdout) as Record<string, unknown>;
    assert.equal(shown.pack, 'dev');
    assert.ok(!('session_from' in shown));
  });

  test('the status line finds the state written under the live id', () => {
    withLive();
    env.setState('--pack', 'dev', '--stage', 'build', '--title', 'Live');
    assert.ok(env.statusline(LIVE_SESSION).includes('Live'));
    assert.equal(env.statusline(SESSION), '');
  });
});

describe('the argument parser', () => {
  const live = process.env.CLAUDE_CODE_SESSION_ID;
  beforeEach(() => {
    delete process.env.CLAUDE_CODE_SESSION_ID;
  });
  afterEach(() => {
    if (live === undefined) delete process.env.CLAUDE_CODE_SESSION_ID;
    else process.env.CLAUDE_CODE_SESSION_ID = live;
  });

  test('flags become options and the two switches booleans', () => {
    const [command, options] = parseArgs(['install-statusline', '--project', '/p', '--dry-run', '--icons', 'nerd']);
    assert.equal(command, 'install-statusline');
    assert.deepEqual(options, { project: '/p', dryRun: true, icons: 'nerd' });
  });

  test('an unknown command, flag or missing value is a usage error', () => {
    assert.throws(() => parseArgs([]), /unknown command/);
    assert.throws(() => parseArgs(['nope']), /unknown command: nope/);
    assert.throws(() => parseArgs(['list', '--bogus', 'x']), /unexpected argument: --bogus/);
    assert.throws(() => parseArgs(['list', '--project']), /unexpected argument: --project/);
    assert.throws(() => parseArgs(['list', '--pack', 'dev']), /list does not take --pack/);
  });

  test('set needs a session, a pack and a stage, and the live id replaces only the session', () => {
    assert.throws(() => parseArgs(['set', '--pack', 'dev', '--stage', 'plan']), /set needs --session/);
    process.env.CLAUDE_CODE_SESSION_ID = LIVE_SESSION;
    assert.doesNotThrow(() => parseArgs(['set', '--pack', 'dev', '--stage', 'plan']));
    assert.throws(() => parseArgs(['set', '--pack', 'dev']), /set needs --stage/);
  });
});

describe('importing the script', () => {
  test('a program whose argv[1] is not a file neither throws nor prints', () => {
    // The script decides it is the program being run by comparing argv[1] with its own file; a missing path made
    // realpathSync throw while the module was loading.
    const source = `await import(${JSON.stringify(pathToFileURL(STATE).href)});`;
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', source, '/nonexistent/not-a-file'], { env: env.env, cwd: env.root, encoding: 'utf8' });
    assert.deepEqual([result.status, result.stdout, result.stderr], [0, '', '']);
    const missing = spawnSync(process.execPath, ['--input-type=module', '-e', `process.argv[1] = '/nonexistent/x'; ${source}`], { env: env.env, cwd: env.root, encoding: 'utf8' });
    assert.deepEqual([missing.status, missing.stdout, missing.stderr], [0, '', '']);
  });
});

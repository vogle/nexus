// Tests for the task pack's watch script (skills/nexus-task/scripts/task-watch.mts), SPEC-20261221-task-watch: detect, the checks of the session id and the command, open with tmux and Rex, close (AC-4 to AC-8).
// No test starts a real pane or terminal: `tmux` and `rex` are the fakes of tests/fixtures/task-watch/bin, put alone
// on PATH, and the transcripts are copies of the fixtures in tests/fixtures/task-watch/transcripts. The tests are in three files
// (this one, task-watch-detect and task-watch-panes) so that each runs well inside the time limit of scripts/run-tests.
// Run: scripts/run-tests --only task-watch

import assert from 'node:assert/strict';
import { readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { commandOf, ISO, lines, removeWorlds, TMUX_ENV, World } from './fixtures/task-watch/world.mts';
import { after as afterAll, describe, test } from 'node:test';

import { windowsSkip } from './helpers/platform.mts';

const FAKES = windowsSkip('posix-feature', 'the fake host programs are scripts that need the executable bit on PATH');

afterAll(removeWorlds);

describe('detect: which host would open the panes (REQ-4; AC-4)', { skip: FAKES }, () => {
  const hostOf = (stdout: string): string => lines(stdout)[0]!;

  test('AC-4: tmux, when TMUX is set and tmux is on PATH; tmux itself is not run', async () => {
    const world = new World();
    world.install('tmux');
    const result = await world.run(['detect'], { TMUX: '/tmp/tmux-501/default,4242,0' });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(hostOf(result.stdout), 'host: tmux');
    assert.match(result.stdout, /tmux: TMUX is set and tmux is on PATH/);
    assert.deepEqual(world.calls(), []);
  });

  test('AC-4: rex, when a fake rex answers `whoami`, which is called with --autostart=false so that it cannot start a server', async () => {
    const world = new World();
    world.install('rex');
    const result = await world.run(['detect']);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(hostOf(result.stdout), 'host: rex');
    assert.deepEqual(world.calls().map((call) => `${call.tool} ${call.args.join(' ')}`), ['rex whoami --json']);
    assert.ok(world.calls().every((call) => call.autostart === false), 'whoami is asked with --autostart=false');
  });

  test('detect starts nothing: tmux is told by the environment with no call, and the only call is rex whoami --autostart=false', async () => {
    const world = new World();
    world.install('tmux', 'rex');
    const result = await world.run(['detect'], { FAKE_DOWN: '1' });
    assert.equal(hostOf(result.stdout), 'host: stream');
    assert.deepEqual(world.calls().map((call) => `${call.tool} ${call.args.join(' ')} ${call.autostart === false}`), ['rex whoami --json true']);
    const inside = new World();
    inside.install('tmux', 'rex');
    assert.equal(hostOf((await inside.run(['detect'], { TMUX: '/tmp/x,1,0' })).stdout), 'host: tmux');
    assert.deepEqual(inside.calls(), []);
  });

  test('AC-4: stream, with an empty PATH', async () => {
    const world = new World();
    const result = await world.run(['detect']);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(hostOf(result.stdout), 'host: stream');
    for (const host of ['tmux', 'rex']) assert.match(result.stdout, new RegExp(`^${host}: `, 'm'));
  });

  test('the order is tmux, rex, stream: the first host that answers wins', async () => {
    const world = new World();
    world.install('tmux', 'rex');
    assert.equal(hostOf((await world.run(['detect'], { TMUX: '/tmp/x,1,0' })).stdout), 'host: tmux');
    assert.equal(hostOf((await world.run(['detect'])).stdout), 'host: rex', 'not inside tmux: rex is next');
    assert.equal(hostOf((await world.run(['detect'], { FAKE_DOWN: '1' })).stdout), 'host: stream', 'no server answers');
  });

  test('rex needs `rex whoami` to answer', async () => {
    const world = new World();
    world.install('rex');
    assert.equal(hostOf((await world.run(['detect'], { FAKE_DOWN: '1' })).stdout), 'host: stream');
  });

  test('TMUX set without tmux on PATH is not tmux; tmux on PATH outside tmux is not tmux', async () => {
    const empty = new World();
    assert.equal(hostOf((await empty.run(['detect'], { TMUX: '/tmp/x,1,0' })).stdout), 'host: stream');
    const outside = new World();
    outside.install('tmux');
    const result = await outside.run(['detect']);
    assert.equal(hostOf(result.stdout), 'host: stream');
    assert.match(result.stdout, /tmux: TMUX is not set/);
  });

  test('--host asks about one host only: its name when it answers, stream when it does not; a host this script does not have is refused', async () => {
    const world = new World();
    world.install('rex');
    const forced = await world.run(['detect', '--host', 'rex']);
    assert.equal(hostOf(forced.stdout), 'host: rex');
    assert.deepEqual(world.calls().map((call) => call.tool), ['rex']);
    assert.equal(hostOf((await world.run(['detect', '--host', 'tmux'])).stdout), 'host: stream');
    for (const other of ['orca', 'hc', 'zsh', 'iterm2']) {
      const bad = await world.run(['detect', '--host', other]);
      assert.equal(bad.status, 2, other);
      assert.equal(bad.stdout, '');
      assert.match(bad.stderr, /tmux and rex/, 'the message names the hosts there are');
      assert.match(bad.stderr, /summary \(stream\)/);
    }
  });
});

describe('a session id and a command are checked before they reach a host program (REQ-9; AC-8)', { skip: FAKES }, () => {
  const EVIL_IDS = ['abc;rm', 'abc def', 'abc$(id)', 'abc"x', "abc'x", 'abc`id`', 'abc|x', '-abc', 'abc/x', '../x', 'a'.repeat(65)];

  for (const evil of EVIL_IDS) test(`AC-8: a session id ${JSON.stringify(evil)} gives id-bad, exit 1, and the fake host records no call`, async () => {
    const world = new World();
    world.install('tmux', 'rex');
    world.addRecord(8, { session: 'ab8cd8ef-1111-4222-8333-444455556666' });
    const agents = JSON.parse(readFileSync(world.agents, 'utf8')) as { id?: string }[];
    agents[0]!.id = evil;
    writeFileSync(world.agents, JSON.stringify(agents));
    for (const host of evil === EVIL_IDS[0] ? ['tmux', 'rex'] : ['tmux']) {
      const result = await world.open(host, ['8'], { TMUX: '/tmp/x,1,0' });
      assert.equal(result.status, 1, `${host}: ${result.stdout}${result.stderr}`);
      assert.match(result.stdout, /^id-bad: task-8 /m);
      assert.ok(!result.stdout.includes(evil), 'the value is not echoed');
    }
    assert.deepEqual(world.calls(), []);
    assert.equal(world.watch(), null);
  });

  const EVIL_COMMANDS = ['claude --dangerously-skip-permissions', 'claude;ls', 'claude && ls', 'rel/claude', './claude', '$(id)', 'source', '/abs path/claude', '-x', 'a"b', "a'b", 'PROJECT/bin/claude'];

  for (const command of EVIL_COMMANDS) test(`AC-8: a command ${JSON.stringify(command)} is refused as command-bad, exit 1, with no call to the host`, async () => {
    const world = new World();
    world.install('tmux');
    world.addRecord(8);
    const result = await world.run(['open', world.taskDir, '--agents', world.agents, '--project', world.project, '--host', 'tmux', '--command', command.replace('PROJECT', world.project), '8'], { TMUX: '/tmp/x,1,0' });
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stdout, /^command-bad: /m);
    assert.deepEqual(world.calls(), []);
  });
});

describe('open with tmux and Rex (REQ-5, REQ-6; AC-5, AC-6)', { skip: FAKES }, () => {
  test('AC-5: tmux opens one pane per running session that runs `<command> attach <id>`, and watch.json lists each', async () => {
    const world = new World();
    world.install('tmux');
    world.addRecord(8);
    world.addRecord(9);
    const result = await world.open('tmux', [], TMUX_ENV);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    const opened = world.calls('open');
    assert.equal(opened.length, 2);
    assert.deepEqual(opened.map((call) => commandOf(call.args)), [['claude', 'attach', 'ab8cd8ef1'], ['claude', 'attach', 'ab9cd9ef2']]);
    assert.deepEqual(opened[0]!.args.slice(0, opened[0]!.args.indexOf('--')), ['split-window', '-d', '-P', '-F', '#{pane_id}', '-t', '%7']);
    assert.deepEqual(opened.map((call) => call.socket), ['/tmp/tmux-501/default', '/tmp/tmux-501/default'], 'every call goes to the server named in $TMUX (-S)');
    const watch = world.watch()!;
    assert.equal(watch.version, 1);
    assert.deepEqual(watch.panes.map(({ opened: _time, ...rest }) => rest), [
      { host: 'tmux', task: 8, session: 'ab8cd8ef1', pane: '%101', scope: '4242' },
      { host: 'tmux', task: 9, session: 'ab9cd9ef2', pane: '%102', scope: '4242' },
    ]);
    for (const pane of watch.panes) assert.match(pane.opened, ISO);
    assert.match(result.stdout, /^opened: task-8 \(tmux %101\)$/m);
    assert.match(result.stdout, /^opened: task-9 \(tmux %102\)$/m);
    assert.deepEqual(readdirSync(world.taskDir).filter((name) => name.includes('tmp')), [], 'no temporary file is left');
  });

  test('without TMUX_PANE the pane is split from the active one; the command is the one given, an absolute path included', async () => {
    const world = new World();
    world.install('tmux');
    world.addRecord(8);
    const result = await world.run(['open', world.taskDir, '--agents', world.agents, '--project', world.project, '--host', 'tmux', '--command', '/usr/local/bin/claude-work', '8'], { TMUX: TMUX_ENV.TMUX });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    const call = world.calls('open')[0]!;
    assert.ok(!call.args.includes('-t'));
    assert.deepEqual(commandOf(call.args), ['/usr/local/bin/claude-work', 'attach', 'ab8cd8ef1']);
  });

  test('AC-5: Rex asks `whoami` for the session and block, splits beside that block, and records the new block', async () => {
    const world = new World();
    world.install('rex');
    world.addRecord(8);
    world.addRecord(9);
    const result = await world.open('rex');
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.deepEqual(world.calls('detect').map((call) => call.args), [['whoami', '--json']]);
    const opened = world.calls('open');
    assert.deepEqual(opened.map((call) => call.args), [
      ['split', '-s', 'session:0aa1-fake', '-b', 'block:0cc3-main', '--split=right', '--focus=false', '--json', '--label', 'task-8', '--shell=none', '--', 'claude', 'attach', 'ab8cd8ef1'],
      ['split', '-s', 'session:0aa1-fake', '-b', 'block:0cc3-main', '--split=right', '--focus=false', '--json', '--label', 'task-9', '--shell=none', '--', 'claude', 'attach', 'ab9cd9ef2'],
    ]);
    assert.deepEqual(world.watch()!.panes.map(({ opened: _time, ...rest }) => rest), [
      { host: 'rex', task: 8, session: 'ab8cd8ef1', pane: 'block:new-1', scope: 'session:0aa1-fake' },
      { host: 'rex', task: 9, session: 'ab9cd9ef2', pane: 'block:new-2', scope: 'session:0aa1-fake' },
    ]);
  });

  test('a session that is not running gets no pane, and a second `open` does not open a pane again', async () => {
    const world = new World();
    world.install('tmux');
    world.addRecord(8);
    world.addRecord(13);
    const first = await world.open('tmux', [], TMUX_ENV);
    assert.equal(first.status, 0, first.stdout);
    assert.match(first.stdout, /^skipped: task-13 \(session finished\)$/m);
    assert.equal(world.calls('open').length, 1);
    const second = await world.open('tmux', [], TMUX_ENV);
    assert.equal(second.status, 0, second.stdout);
    assert.match(second.stdout, /^already-open: task-8 \(tmux %101\)$/m);
    assert.equal(world.calls('open').length, 1, 'no second pane');
    assert.equal(world.watch()!.panes.length, 1);
  });

  test('a host that was asked for but is not usable is host-unavailable (exit 1), and with no host at all nothing is opened', async () => {
    const world = new World();
    world.install('tmux');
    world.addRecord(8);
    const forced = await world.open('tmux');
    assert.equal(forced.status, 1);
    assert.match(forced.stdout, /^host-unavailable: tmux \(TMUX is not set/m);
    const none = await world.run(['open', world.taskDir, '--agents', world.agents, '--project', world.project, '--command', 'claude', '8']);
    assert.equal(none.status, 1);
    assert.match(none.stdout, /^no-host: /m);
    assert.deepEqual(world.calls(), []);
    assert.equal(world.watch(), null);
  });

  test('AC-6: when the host fails on the second session, open-failed names it, exit 1, the first pane stays recorded', async () => {
    const world = new World();
    world.install('tmux');
    world.addRecord(8);
    world.addRecord(9);
    world.addRecord(11);
    const result = await world.open('tmux', [], { ...TMUX_ENV, FAKE_FAIL_OPEN: '2' });
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stdout, /^open-failed: task-9 \(tmux\)$/m);
    assert.match(result.stdout, /^ {2}detail: no space for new pane$/m);
    assert.equal(world.calls('open').length, 2, 'the third session is not tried');
    assert.deepEqual(world.watch()!.panes.map((pane) => [pane.host, pane.task, pane.pane]), [['tmux', 8, '%101']]);
  });

  test('a host that fails on the first session is open-failed too, and nothing is recorded', async () => {
    const world = new World();
    world.install('rex');
    world.addRecord(8);
    const result = await world.open('rex', [], { FAKE_FAIL_OPEN: '1' });
    assert.equal(result.status, 1);
    assert.match(result.stdout, /^open-failed: task-8 \(rex\)$/m);
    assert.equal(world.watch(), null);
  });
});

describe('close only what watch.json records (REQ-7, REQ-8; AC-7)', { skip: FAKES }, () => {
  const pane = (host: string, task: number, id: string, extra: object = {}): object => ({ host, task, session: `s${task}`, pane: id, opened: '2026-12-21T10:00:00.000Z', ...extra });

  test('AC-7: close calls the host for the recorded panes only, a missing pane is gone and removed, others are never passed on', async () => {
    const world = new World();
    world.install('tmux');
    world.writeWatch([pane('tmux', 8, '%101', { scope: '4242' }), pane('tmux', 9, '%102', { scope: '4242' }), pane('tmux', 11, '%103', { scope: '4242' })]);
    const result = await world.close([], { ...TMUX_ENV, FAKE_MISSING: '%102' });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    const targets = world.calls('close').map((call) => call.args);
    assert.deepEqual(targets, [['kill-pane', '-t', '%101'], ['kill-pane', '-t', '%102'], ['kill-pane', '-t', '%103']]);
    assert.deepEqual(world.calls('close').map((call) => call.socket), ['/tmp/tmux-501/default', '/tmp/tmux-501/default', '/tmp/tmux-501/default']);
    assert.match(result.stdout, /^closed: task-8 \(tmux %101\)$/m);
    assert.match(result.stdout, /^gone: task-9 \(tmux %102\)$/m);
    assert.deepEqual(world.watch()!.panes, []);
  });

  test('a pane that the user opened (not in watch.json) is never passed to the host', async () => {
    const world = new World();
    world.install('tmux');
    world.writeWatch([pane('tmux', 8, '%101', { scope: '4242' })]);
    const result = await world.close([], TMUX_ENV);
    assert.equal(result.status, 0, result.stdout);
    assert.deepEqual(world.calls().map((call) => call.args.join(' ')), ['kill-pane -t %101']);
  });

  test('a pane the host refuses to close is close-failed (exit 1) and stays recorded; the others are closed', async () => {
    const world = new World();
    world.install('tmux');
    world.writeWatch([pane('tmux', 8, '%101', { scope: '4242' }), pane('tmux', 9, '%102', { scope: '4242' })]);
    const result = await world.close([], { ...TMUX_ENV, FAKE_REFUSE: '%101' });
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stdout, /^close-failed: task-8 \(tmux %101\)$/m);
    assert.match(result.stdout, /^closed: task-9 \(tmux %102\)$/m);
    assert.deepEqual(world.watch()!.panes.map((entry) => entry.pane), ['%101']);
  });

  test('task numbers limit close to those tasks', async () => {
    const world = new World();
    world.install('tmux');
    world.writeWatch([pane('tmux', 8, '%101', { scope: '4242' }), pane('tmux', 9, '%102', { scope: '4242' })]);
    const result = await world.close(['9'], TMUX_ENV);
    assert.equal(result.status, 0, result.stdout);
    assert.deepEqual(world.calls('close').map((call) => call.args[2]), ['%102']);
    assert.deepEqual(world.watch()!.panes.map((entry) => entry.pane), ['%101']);
  });

  test('a tmux pane of another tmux server is not touched: it is close-failed and stays recorded', async () => {
    const world = new World();
    world.install('tmux');
    world.writeWatch([pane('tmux', 8, '%101', { scope: '4242' })]);
    const environments: Record<string, string>[] = [{ TMUX: '/tmp/tmux-501/default,9999,0' }, {}];
    for (const env of environments) {
      const result = await world.close([], env);
      assert.equal(result.status, 1, result.stdout);
      assert.match(result.stdout, /^close-failed: task-8 \(tmux %101\)$/m);
    }
    assert.deepEqual(world.calls(), []);
    assert.equal(world.watch()!.panes.length, 1);
  });

  test('Rex closes a block in its own session through the API, and a block that is not found is gone', async () => {
    const world = new World();
    world.install('rex');
    world.writeWatch([pane('rex', 8, 'block:new-1', { scope: 'session:0aa1-fake' }), pane('rex', 9, 'block:new-2', { scope: 'session:0aa1-fake' })]);
    const result = await world.close([], { FAKE_MISSING: 'block:new-2' });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.deepEqual(world.calls('close').map((call) => call.args), [
      ['api', 'call', '-s', 'session:0aa1-fake', 'block.close', '{"block_id":"block:new-1"}'],
      ['api', 'call', '-s', 'session:0aa1-fake', 'block.close', '{"block_id":"block:new-2"}'],
    ]);
    assert.match(result.stdout, /^gone: task-9 \(rex block:new-2\)$/m);
    assert.deepEqual(world.watch()!.panes, []);
  });

  test('with no watch.json there is nothing to close', async () => {
    const world = new World();
    world.install('tmux');
    const result = await world.close();
    assert.equal(result.status, 0);
    assert.match(result.stdout, /^nothing recorded to close$/m);
    assert.deepEqual(world.calls(), []);
  });

  const BAD_FILES: [string, string][] = [
    ['text that is not JSON', 'not json'],
    ['a pane id that is not one of the host', JSON.stringify({ version: 1, panes: [{ host: 'tmux', task: 8, session: 's8', pane: '-a', opened: '2026-12-21T10:00:00Z' }] })],
    ['a pane id with a shell character', JSON.stringify({ version: 1, panes: [{ host: 'rex', task: 8, session: 's8', pane: 'block:x;ls', opened: '2026-12-21T10:00:00Z' }] })],
    ['a host that is not supported', JSON.stringify({ version: 1, panes: [{ host: 'zsh', task: 8, session: 's8', pane: 't1', opened: '2026-12-21T10:00:00Z' }] })],
    ['a list that is not a list', JSON.stringify({ version: 1, panes: 'all' })],
  ];
  for (const [what, text] of BAD_FILES) {
    test(`a watch.json with ${what} is watch-bad (exit 1) and nothing is closed`, async () => {
      const world = new World();
      world.install('tmux', 'rex');
      writeFileSync(join(world.taskDir, 'watch.json'), text);
      const result = await world.close([], TMUX_ENV);
      assert.equal(result.status, 1, result.stdout);
      assert.match(result.stdout, /^watch-bad: /m);
      assert.deepEqual(world.calls(), []);
      assert.equal(readFileSync(join(world.taskDir, 'watch.json'), 'utf8'), text, 'the file is left as it was');
    });
  }

  test('a watch.json that is a symbolic link is refused, before any pane is opened', { skip: windowsSkip('posix-feature', 'the test makes a symbolic link') }, async () => {
    const world = new World();
    world.install('tmux');
    world.addRecord(8);
    writeFileSync(join(world.dir, 'elsewhere.json'), '{"version":1,"panes":[]}');
    symlinkSync(join(world.dir, 'elsewhere.json'), join(world.taskDir, 'watch.json'));
    const result = await world.open('tmux', [], TMUX_ENV);
    assert.equal(result.status, 1);
    assert.match(result.stdout, /^watch-bad: /m);
    assert.deepEqual(world.calls(), []);
  });
});


describe('boundaries of the checked values (review, round 3)', () => {
  test('a session id of 64 characters is accepted and one of 65 is refused', async () => {
    const { SESSION_ID } = await import('../skills/nexus-task/scripts/task-watch-select.mts');
    assert.ok(SESSION_ID.test('a'.repeat(64)), '64 characters is the longest id');
    assert.ok(!SESSION_ID.test('a'.repeat(65)), '65 characters is refused');
  });

  test('a watch.json entry or file with a field open does not write is watch-bad', async () => {
    const { readWatch, WatchError } = await import('../skills/nexus-task/scripts/task-watch-file.mts');
    const world = new World();
    const entry = { host: 'tmux', task: 8, session: 'ab8cd8ef1', pane: '%3', scope: '4242', opened: '2026-12-21T00:00:00.000Z' };
    world.writeWatch([entry]);
    assert.equal(readWatch(world.taskDir).length, 1, 'the form open writes is read');
    world.writeWatch([{ ...entry, extra: 'x' }]);
    assert.throws(() => readWatch(world.taskDir), WatchError);
    writeFileSync(join(world.taskDir, 'watch.json'), JSON.stringify({ version: 1, panes: [entry], extra: true }));
    assert.throws(() => readWatch(world.taskDir), WatchError);
  });
});

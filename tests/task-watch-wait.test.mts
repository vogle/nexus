// Tests for `stream --wait` of the task pack's watch script (skills/nexus-task/scripts/task-watch.mts), SPEC-20261222-task-run-watch:
// a chosen task whose transcript does not exist yet is checked again on every poll and followed once it appears, and `stream` does not
// exit while it waits. Without `--wait` nothing changes. Work is counted (polls of the script, reads of its output), not seconds.
// Run: scripts/run-tests --only task-watch

import assert from 'node:assert/strict';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { lines, PROJECT_OF_AGENTS, removeWorlds, SCRIPT, SESSIONS, slugOf, World } from './fixtures/task-watch/world.mts';
import { after as afterAll, describe, test } from 'node:test';

afterAll(removeWorlds);

/** The most reads of the output before a test gives up (each read is followed by a short wait). */
const MOST_READS = 500;

type Child = { process: ChildProcessWithoutNullStreams; output: () => string; seen: (text: string) => Promise<void>; stop: () => Promise<void>; exited: () => boolean; ended: () => Promise<number | null> };

/** Starts `stream <task_dir> --agents ... --wait <extra>` in the project folder, with a poll of 50 ms. */
function follow(world: World, extra: string[]): Child {
  const process_ = spawn(process.execPath, [SCRIPT, 'stream', world.taskDir, '--agents', world.agents, '--project', world.project, '--wait', ...extra], { cwd: world.project, env: world.env() });
  let out = '';
  let done = false;
  let code: number | null = null;
  process_.stdout.on('data', (chunk: Buffer) => { out += chunk.toString('utf8'); });
  process_.on('close', (status) => { done = true; code = status; });
  return {
    process: process_,
    output: () => out,
    exited: () => done,
    ended: async () => {
      for (let read = 0; read < MOST_READS && !done; read += 1) await new Promise((next) => setTimeout(next, 20));
      assert.ok(done, `it did not end: ${JSON.stringify(out)}`);
      return code;
    },
    seen: async (text) => {
      for (let read = 0; read < MOST_READS && !out.includes(text); read += 1) await new Promise((next) => setTimeout(next, 20));
      assert.ok(out.includes(text), `never saw ${JSON.stringify(text)} in ${JSON.stringify(out)}`);
    },
    stop: async () => {
      if (done) return;
      const ended = new Promise<void>((next) => process_.once('close', () => next()));
      process_.kill();
      await ended;
    },
  };
}

describe('stream --wait: a transcript that appears after the start is followed (REQ-9)', () => {
  test('a task with no transcript is skipped at first, does not end the stream, and is followed with one `following:` line once its transcript is there', async () => {
    const world = new World();
    world.addRecord(8);
    const child = follow(world, ['8']);
    try {
      await child.seen('skipped: task-8 (transcript missing)');
      assert.ok(!child.output().includes('following: task-8'));
      assert.equal(child.exited(), false, 'it waits: nothing is followed yet and it does not exit');
      world.addTranscript(8);
      await child.seen('following: task-8');
      await child.seen('[task-8] Reading the issue first.');
      assert.equal(child.exited(), false);
      assert.equal(lines(child.output()).filter((line) => line === 'following: task-8').length, 1, 'one following line');
    } finally {
      await child.stop();
    }
  });

  test('a step appended after the transcript appeared is followed too', async () => {
    const world = new World();
    world.addRecord(8);
    const child = follow(world, ['8']);
    try {
      await child.seen('skipped: task-8 (transcript missing)');
      const path = world.writeTranscript(8, ['{"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"First step"}]}}']);
      await child.seen('[task-8] First step');
      const { appendFileSync } = await import('node:fs');
      appendFileSync(path, '{"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"Second step"}]}}\n');
      await child.seen('[task-8] Second step');
    } finally {
      await child.stop();
    }
  });

  test('a task that has its transcript at the start is followed as before (no `following:` line), and another one that gets it later is followed', async () => {
    const world = new World();
    world.addRecord(8);
    world.addRecord(9);
    world.addTranscript(8);
    const child = follow(world, []);
    try {
      await child.seen('skipped: task-9 (transcript missing)');
      await child.seen('[task-8] Reading the issue first.');
      world.addTranscript(9);
      await child.seen('following: task-9');
      await child.seen('[task-9] first line');
      assert.ok(!child.output().includes('following: task-8'), 'a task followed from the start has no following line');
    } finally {
      await child.stop();
    }
  });

  test('a session the agents file does not hold yet is followed once the file is rewritten with it and its transcript is there (the recheck reads the file again)', async () => {
    const world = new World();
    world.addRecord(10); // its session is not in the agents file
    const child = follow(world, ['10']);
    try {
      await child.seen('skipped: task-10 (no session found)');
      assert.equal(child.exited(), false, 'it waits');
      const cwd = `${PROJECT_OF_AGENTS}/.claude/worktrees/task-10`;
      const agents = JSON.parse(readFileSync(world.agents, 'utf8')) as object[];
      writeFileSync(world.agents, JSON.stringify([...agents, { pid: 9, kind: 'background', id: 'none10', sessionId: 'none10', name: 'task-10', cwd, status: 'busy', state: 'working' }]));
      const folder = join(world.projects, slugOf(cwd));
      mkdirSync(folder, { recursive: true });
      writeFileSync(join(folder, 'none10.jsonl'), '{"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"Found it late"}]}}\n');
      await child.seen('following: task-10');
      await child.seen('[task-10] Found it late');
    } finally {
      await child.stop();
    }
  });

  test('an `imported` record, which has no session yet, waits, and is followed when the record names the session and the transcript is there', async () => {
    const world = new World();
    world.addRecord(8, { state: 'imported' });
    const child = follow(world, ['8']);
    try {
      await child.seen('skipped: task-8 (no session, state imported)');
      assert.equal(child.exited(), false, 'imported waits: run may still be writing the session into the record');
      world.addRecord(8, { state: 'running' });
      world.addTranscript(8);
      await child.seen('following: task-8');
      await child.seen('[task-8] Reading the issue first.');
    } finally {
      await child.stop();
    }
  });

  test('a waiting task whose session finished is `skipped: ... (session finished)` once, and the stream then ends with exit 0 (nothing can appear)', async () => {
    const world = new World();
    world.addRecord(8);
    const child = follow(world, ['8']);
    try {
      await child.seen('skipped: task-8 (transcript missing)');
      const agents = JSON.parse(readFileSync(world.agents, 'utf8')) as { id: string; state: string }[];
      writeFileSync(world.agents, JSON.stringify(agents.map((agent) => (agent.id === 'ab8cd8ef1' ? { ...agent, state: 'done' } : agent))));
      await child.seen('skipped: task-8 (session finished)');
      assert.equal(await child.ended(), 0, 'it ends with exit 0');
      assert.match(child.output(), /^task-watch stream: 0 sessions, 1 skipped$/m);
      assert.equal(lines(child.output()).filter((line) => line === 'skipped: task-8 (session finished)').length, 1);
    } finally {
      await child.stop();
    }
  });

  test('when one of two waiting tasks can no longer appear it is reported once and the other is still followed when its transcript comes', async () => {
    const world = new World();
    world.addRecord(8);
    world.addRecord(13);
    const child = follow(world, ['8', '13']);
    try {
      await child.seen('skipped: task-13 (session finished)');
      await child.seen('skipped: task-8 (transcript missing)');
      assert.equal(child.exited(), false);
      world.addTranscript(8);
      await child.seen('following: task-8');
    } finally {
      await child.stop();
    }
  });
});

describe('stream --wait: what does not wait, and what is unchanged without it', () => {
  test('without --wait a stream with no transcript prints the skipped line and exits 0 at once, as before', async () => {
    const world = new World();
    world.addRecord(8);
    const result = await world.run(['stream', world.taskDir, '--agents', world.agents, '--project', world.project, '8']);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /^skipped: task-8 \(transcript missing\)$/m);
    assert.match(result.stdout, /^task-watch stream: 0 sessions, 1 skipped$/m);
  });

  test('with --wait, tasks that can never be followed do not make it wait, and each is named: no record, a finished session, a transcript that is a link', async () => {
    const cases: { why: string; set: (world: World) => number; line: RegExp }[] = [
      { why: 'no record', set: () => 99, line: /^skipped: task-99 \(no record\)$/m },
      { why: 'a finished session', set: (world) => { world.addRecord(13); return 13; }, line: /^skipped: task-13 \(session finished\)$/m },
      {
        why: 'a transcript that is a link',
        set: (world) => {
          world.addRecord(8);
          const folder = join(world.projects, slugOf(`${PROJECT_OF_AGENTS}/.claude/worktrees/task-8`));
          mkdirSync(folder, { recursive: true });
          const target = join(world.dir, 'elsewhere.jsonl');
          writeFileSync(target, '{}\n');
          symlinkSync(target, join(folder, `${SESSIONS[8]!.sessionId}.jsonl`));
          return 8;
        },
        line: /^skipped: task-8 \(transcript is a link\)$/m,
      },
    ];
    for (const { why, set, line } of cases) {
      const world = new World();
      const number = set(world);
      const result = await world.run(['stream', world.taskDir, '--agents', world.agents, '--project', world.project, '--wait', String(number)]);
      assert.equal(result.status, 0, `${why}: ${result.stdout}${result.stderr}`);
      assert.match(result.stdout, line, why);
      assert.match(result.stdout, /^task-watch stream: 0 sessions, 1 skipped$/m, why);
    }
  });

  test('--wait and --once together are bad input (exit 2): one follows, the other ends', async () => {
    const world = new World();
    world.addRecord(8);
    const result = await world.run(['stream', world.taskDir, '--agents', world.agents, '--project', world.project, '--wait', '--once', '8']);
    assert.equal(result.status, 2, result.stdout);
    assert.match(result.stderr, /--wait/);
    assert.equal(result.stdout, '');
  });
});

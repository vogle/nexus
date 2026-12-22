// `detect`, `open` and `close`: panes of a terminal tool for the running task sessions (SPEC-20261221-task-watch REQ-4 to REQ-9).
// The session ids and the command are checked here, before any host program is started: a value that does not match its fixed
// pattern is `id-bad` or `command-bad` and nothing is opened (REQ-9). `open --summary` opens one pane that runs this script's own
// `stream` mode instead of one attach pane for each session (SPEC-20261222-task-run-watch REQ-4 to REQ-8).

import { lstatSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { commandProblem, normalizeCommand } from './task-state.mts';
import { runnerFor, tail } from './task-watch-exec.mts';
import { LockedError, readWatch, withLock, writeWatch, WatchError, type Entry, type SessionEntry, type SummaryEntry } from './task-watch-file.mts';
import { ADAPTERS, detectHost, isHost, type Ctx, type HostName } from './task-watch-hosts.mts';
import { plan, SESSION_ID, taskDirProblem, UsageError, type Chosen } from './task-watch-select.mts';
import { plain } from './task-watch-steps.mts';

type PaneOptions = { folder: string | undefined; numbers: number[]; values: Record<string, string>; flags: string[] };
type Out = { out: (text: string) => void };

const ctxOf = (env: NodeJS.ProcessEnv): Ctx => ({ env, run: runnerFor(env) });

/** The host the user forced with `--host`, or undefined; a name that is no host is bad input. */
function forcedHost(options: PaneOptions): HostName | undefined {
  const value = options.values.host;
  if (value === undefined) return undefined;
  if (!isHost(value)) throw new UsageError(`--host ${JSON.stringify(value.slice(0, 20))} is not a host of this script: the hosts are tmux and rex, and every other terminal uses the summary (stream)`);
  return value;
}

/** `detect`: the host that would be used, then the evidence of each host asked. The first line is `host: <name>`. */
export async function detectMode(options: PaneOptions, env: NodeJS.ProcessEnv, io: Out): Promise<number> {
  const found = await detectHost(ctxOf(env), forcedHost(options));
  io.out(`host: ${found.host}\n${found.lines.map((line) => `${plain(line)}\n`).join('')}`);
  if (found.host === 'stream') io.out('stream is the fallback: it works in any terminal and writes nothing\n');
  return 0;
}

/** The command of `--command`, `claude` for `auto`, or the reason it is refused (the rules of `task-state.mts command`). */
function commandOf(options: PaneOptions): { command: string } | { problem: string } {
  const value = options.values.command!;
  const project = resolve(options.values.project ?? process.cwd());
  const problem = commandProblem(value, project);
  if (problem !== null) return { problem: plain(problem) };
  return { command: value === 'auto' ? 'claude' : normalizeCommand(value) };
}

/** The chosen sessions whose id does not match SESSION_ID. */
const badIds = (chosen: Chosen[]): Chosen[] => chosen.filter((session) => !SESSION_ID.test(session.id));

/** The project folder of the command line: `--project`, else the folder the script runs in. */
const projectOf = (options: PaneOptions): string => resolve(options.values.project ?? process.cwd());

/** Runs `body` with the lock of the task folder; a lock held by another run is `watch-locked` (exit 1) and nothing is done. */
async function locked(folder: string, io: Out, body: () => Promise<number>): Promise<number> {
  try {
    return await withLock(folder, body);
  } catch (err) {
    if (!(err instanceof LockedError)) throw err;
    io.out(`watch-locked: ${plain(err.message)}\n`);
    return 1;
  }
}

/** The task folder of the command line when the rule of the other stages accepts it; else `task-dir-bad` is printed and it is null. */
function checkedFolder(options: PaneOptions, io: Out): string | null {
  const why = taskDirProblem(options.folder!, projectOf(options));
  if (why === null) return options.folder!;
  io.out(`task-dir-bad: ${plain(why)}\n`);
  return null;
}

/** `open`: one pane for each chosen running session. */
export async function openMode(options: PaneOptions, env: NodeJS.ProcessEnv, io: Out): Promise<number> {
  if (options.flags.includes('summary')) return await openSummaryMode(options, env, io);
  const forced = forcedHost(options);
  const asked = commandOf(options);
  if ('problem' in asked) {
    io.out(`command-bad: ${asked.problem}\n`);
    return 1;
  }
  const folder = checkedFolder(options, io);
  if (folder === null) return 1;
  const chosen = plan(folder, options.values.agents!, projectOf(options), options.numbers);
  for (const skipped of chosen.skipped) io.out(`skipped: ${skipped.task} (${skipped.reason})\n`);
  const bad = badIds(chosen.chosen);
  if (bad.length > 0) {
    for (const session of bad) io.out(`id-bad: ${session.task} (the session id has characters a session id never has)\n`);
    return 1;
  }
  return await locked(folder, io, () => openPanes(folder, chosen.chosen, asked.command, forced, env, io));
}

async function openPanes(folder: string, sessions: Chosen[], command: string, forced: HostName | undefined, env: NodeJS.ProcessEnv, io: Out): Promise<number> {
  let recorded: Entry[];
  try {
    recorded = readWatch(folder);
  } catch (err) {
    if (err instanceof WatchError) return watchBad(err, io);
    throw err;
  }
  const ctx = ctxOf(env);
  const found = await detectHost(ctx, forced);
  if (found.host === 'stream') return noHost(found.lines, forced, io);
  const adapter = ADAPTERS[found.host];
  let failed = false;
  let opened = 0;
  for (const session of sessions) {
    const earlier = recorded.find((entry): entry is SessionEntry => entry.kind === undefined && entry.host === adapter.name && entry.task === session.number && entry.session === session.id);
    if (earlier !== undefined) {
      io.out(`already-open: ${session.task} (${adapter.name} ${earlier.pane})\n`);
      continue;
    }
    const made = await adapter.open(ctx, { label: `task-${session.number}`, argv: [command, 'attach', session.id], info: found.info });
    if (!made.ok) {
      io.out(`open-failed: ${session.task} (${adapter.name})\n  detail: ${plain(made.why)}\n`);
      failed = true;
      break;
    }
    const entry: SessionEntry = { host: adapter.name, task: session.number, session: session.id, pane: made.opened.pane, ...(made.opened.scope === undefined ? {} : { scope: made.opened.scope }), opened: new Date().toISOString() };
    // Recorded as soon as it is open, so that a later failure keeps what was opened.
    try {
      writeWatch(folder, [...recorded, entry]);
    } catch {
      io.out(`watch-write-failed: ${session.task} (${adapter.name} ${entry.pane}) is open but could not be recorded in watch.json; close that pane by hand\n`);
      failed = true;
      break;
    }
    recorded = [...recorded, entry];
    opened += 1;
    io.out(`opened: ${session.task} (${adapter.name} ${entry.pane})\n`);
  }
  io.out(`task-watch open: ${adapter.name}, ${opened} opened of ${sessions.length}${failed ? ', stopped at a failure' : ''}\n`);
  return failed ? 1 : 0;
}

/** The refusal when `detect` found no host to use: `no-host`, or `host-unavailable` for a host the user forced. */
function noHost(lines: string[], forced: HostName | undefined, io: Out): number {
  const evidence = lines.map((line) => plain(line)).join('; ');
  io.out(forced === undefined ? `no-host: no supported host found (${evidence}); use stream\n` : `host-unavailable: ${forced} (${plain(lines[0]!.slice(forced.length + 2))})\n`);
  return 1;
}

/** Why the agents file of `--summary` may not be put on a command line, or null: `path` (already absolute) is a regular file that is not a link. */
function agentsProblem(path: string): string | null {
  try {
    const info = lstatSync(path);
    if (info.isSymbolicLink()) return `${path} is a link: --agents must be the agents file itself`;
    if (!info.isFile()) return `${path} is not a file`;
  } catch {
    return `${path} does not exist`;
  }
  return null;
}

/** The path of this script, which the summary pane runs again in `stream` mode. */
const SCRIPT_PATH = fileURLToPath(new URL('./task-watch.mts', import.meta.url));

/**
 * `open --summary`: one pane that runs `node <this script> stream <task folder> --agents <file> --project <project> [<number>...]`.
 * The command is built from the path of the running Node, the path of this script, and the task folder, the project folder and the
 * agents file, each made absolute against the current folder and checked here (the pane starts in a folder of its own, so no relative
 * path reaches it); `--wait` makes the stream wait for a transcript that does not exist yet; the numbers are digits. No value of the issue text, a record or a transcript is in it, and the
 * host starts it without a shell.
 */
async function openSummaryMode(options: PaneOptions, env: NodeJS.ProcessEnv, io: Out): Promise<number> {
  const forced = forcedHost(options);
  if (options.values.command !== undefined) throw new UsageError('--command is for the attach panes: open --summary runs this script and takes no --command');
  const agents = resolve(options.values.agents!);
  const problem = agentsProblem(agents);
  if (problem !== null) throw new UsageError(problem);
  const folder = checkedFolder(options, io);
  if (folder === null) return 1;
  const project = projectOf(options);
  // The records and the agents file are read once here, so that a file the stream cannot use is bad input now and not a pane that ends at once.
  plan(folder, agents, project, options.numbers);
  const argv = [process.execPath, SCRIPT_PATH, 'stream', resolve(folder), '--agents', agents, '--project', project, '--wait', ...options.numbers.map(String)];
  return await locked(folder, io, () => openSummaryPane(folder, argv, forced, env, io));
}

async function openSummaryPane(folder: string, argv: string[], forced: HostName | undefined, env: NodeJS.ProcessEnv, io: Out): Promise<number> {
  let recorded: Entry[];
  try {
    recorded = readWatch(folder);
  } catch (err) {
    if (err instanceof WatchError) return watchBad(err, io);
    throw err;
  }
  const earlier = (host: HostName): SummaryEntry | undefined => recorded.find((entry): entry is SummaryEntry => entry.kind === 'summary' && entry.host === host);
  const already = (entry: SummaryEntry): number => {
    io.out(`already-open: summary (${entry.host} ${entry.pane})\n`);
    return 0;
  };
  // A host the user forced is known without asking it, so an open summary pane is found before any host program is started.
  const known = forced === undefined ? undefined : earlier(forced);
  if (known !== undefined) return already(known);
  const ctx = ctxOf(env);
  const found = await detectHost(ctx, forced);
  if (found.host === 'stream') return noHost(found.lines, forced, io);
  const adapter = ADAPTERS[found.host];
  const open = earlier(adapter.name);
  if (open !== undefined) return already(open);
  const made = await adapter.open(ctx, { label: 'task-summary', argv, info: found.info });
  if (!made.ok) {
    io.out(`open-failed: summary (${adapter.name})\n  detail: ${plain(made.why)}\n`);
    return 1;
  }
  const entry: SummaryEntry = { kind: 'summary', host: adapter.name, pane: made.opened.pane, ...(made.opened.scope === undefined ? {} : { scope: made.opened.scope }), opened: new Date().toISOString() };
  try {
    writeWatch(folder, [...recorded, entry]);
  } catch {
    io.out(`watch-write-failed: summary (${adapter.name} ${entry.pane}) is open but could not be recorded in watch.json; close that pane by hand\n`);
    return 1;
  }
  io.out(`opened: summary (${adapter.name} ${entry.pane})\ntask-watch open: ${adapter.name}, summary pane opened\n`);
  return 0;
}

function watchBad(err: WatchError, io: Out): number {
  io.out(`watch-bad: ${plain(err.message)}\n`);
  return 1;
}

/** `close`: the recorded panes (those of the named tasks, or all), each closed through its own host and removed from `watch.json`. */
export async function closeMode(options: PaneOptions, env: NodeJS.ProcessEnv, io: Out): Promise<number> {
  const summary = options.flags.includes('summary');
  if (summary && options.numbers.length > 0) throw new UsageError('close --summary closes the summary pane only and takes no task number');
  const folder = checkedFolder(options, io);
  if (folder === null) return 1;
  return await locked(folder, io, () => closePanes(folder, options.numbers, summary, env, io));
}

/** The label of a recorded pane in a message. */
const labelOf = (entry: Entry): string => (entry.kind === 'summary' ? 'summary' : `task-${entry.task}`);

/** The recorded panes a `close` is about: with `--summary` the summary pane, with task numbers those tasks' panes (never the summary), else all. */
function wantedOf(recorded: Entry[], numbers: number[], summary: boolean): Entry[] {
  if (summary) return recorded.filter((entry) => entry.kind === 'summary');
  if (numbers.length === 0) return recorded;
  return recorded.filter((entry) => entry.kind === undefined && numbers.includes(entry.task));
}

async function closePanes(folder: string, numbers: number[], summary: boolean, env: NodeJS.ProcessEnv, io: Out): Promise<number> {
  let recorded: Entry[];
  try {
    recorded = readWatch(folder);
  } catch (err) {
    if (err instanceof WatchError) return watchBad(err, io);
    throw err;
  }
  const wanted = wantedOf(recorded, numbers, summary);
  if (wanted.length === 0) {
    io.out(recorded.length === 0 ? 'nothing recorded to close\n' : summary ? 'no recorded summary pane\n' : 'no recorded pane for these tasks\n');
    return 0;
  }
  const ctx = ctxOf(env);
  let failed = false;
  let remaining = recorded;
  for (const entry of wanted) {
    const done = await ADAPTERS[entry.host].close(ctx, { pane: entry.pane, ...(entry.scope === undefined ? {} : { scope: entry.scope }) });
    const label = `${labelOf(entry)} (${entry.host} ${entry.pane})`;
    if (done.result === 'failed') {
      io.out(`close-failed: ${label}\n  detail: ${plain(tail(done.why))}\n`);
      failed = true;
      continue;
    }
    io.out(`${done.result}: ${label}\n`);
    const after = remaining.filter((other) => other !== entry);
    try {
      writeWatch(folder, after);
    } catch {
      io.out(`watch-write-failed: ${label} is closed but is still in watch.json; remove the entry by hand\n`);
      return 1;
    }
    remaining = after;
  }
  io.out(`task-watch close: ${wanted.length} recorded, ${remaining.length} left\n`);
  return failed ? 1 : 0;
}

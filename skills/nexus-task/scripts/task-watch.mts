#!/usr/bin/env node
// Nexus task watch: shows what the running task sessions are doing (SPEC-20261221-task-watch).
//
//   task-watch.mts stream <task_dir> --agents <file> [--project <dir>] [--transcripts <dir>] [--last <n>] [--once | --wait] [<number>...]
//   task-watch.mts detect [--host <tmux|rex>]
//   task-watch.mts open   <task_dir> --agents <file> --command <command> [--host <tmux|rex>] [--project <dir>] [<number>...]
//   task-watch.mts open   <task_dir> --agents <file> --summary [--host <tmux|rex>] [--project <dir>] [<number>...]
//   task-watch.mts close  <task_dir> [--project <dir>] [--summary | <number>...]
//
// <task_dir> holds the task records of the task pack; `--agents` is the file `<command> agents --json --all` printed. The tasks
// are the numbers given, or without numbers the records that are `running` or `needs-input`.
//
// stream   Follows the transcript of each chosen running session and prints one line per step, `[task-<n>] <step>`: the first
//          line of what the session said, or `<Tool> <short input>` for a tool it used, at most 200 characters with every control
//          character removed, and `[task-<n>] ! waiting for: <text>` when the agents file says the session waits. The last
//          `--last` steps (default 20) of each transcript come first. Without `--once` it then keeps following until interrupted;
//          with `--once` it prints what is there and exits. A task with no running session or no transcript gives one
//          `skipped: task-<n> (<reason>)` line. With `--wait` (not with `--once`) a chosen task whose session or transcript is
//          missing (`no session, state <state>` for the states `imported`, `running` and `needs-input` only, `no session found`,
//          `transcript missing`) is checked again on every poll and followed once its transcript is there, with one `following:
//          task-<n>` line and its last steps; the stream then does not end while such a task is waiting. A waiting task that
//          can no longer appear (its session finished, its transcript is a link, its state is `done`, `failed` or `pr-open`) is
//          named once with `skipped: task-<n> (<reason>)`, and when nothing is followed and nothing can still appear the stream
//          ends with exit 0. The agents file is read again at each check, so a session that started after it was
//          written is followed only if the file is rewritten. Transcripts are read, never written. They are found in `NEXUS_TASK_WATCH_PROJECTS`
//          or `--transcripts`, else in `projects` of the Claude Code folder.
// detect   Prints `host: <tmux|rex|stream>` and the evidence for each host it tried. `stream` is what it says when no supported
//          host is found. It starts no server and no app: tmux is told by `$TMUX` and the PATH alone (no call at all), Rex is
//          asked with `rex whoami --json --autostart=false`.
// open     Opens one pane or terminal of the host for each chosen running session, running `<command> attach <id>`, and records it
//          in `<task_dir>/watch.json`.
// open --summary
//          Opens ONE pane that runs this script's own `stream` mode (`node <this script> stream <task_dir> --agents <file>
//          --project <project> --wait [<number>...]`), recorded in `watch.json` as a summary pane (`kind: "summary"`, no task or session).
//          It takes no `--command`. The command is built only from the path of the running Node, the path of this script and the
//          checked task folder, project folder and agents file (an absolute path of a regular file that is not a link) and the
//          task numbers, and the host starts it without a shell. The pane reads the agents file as it was when the pane opened
//          (its "waiting" marks are of that moment); the step lines keep following. Typing in the pane goes to no session.
//          `already-open: summary` when a summary pane is recorded for the host (no host program is started for it).
// close    Closes the panes recorded in `<task_dir>/watch.json` (only those) and removes each closed one from the file. Without
//          numbers it closes every recorded pane, the summary pane too; with task numbers only the panes of those tasks (the
//          summary pane stays); with `--summary` the summary pane only (and no numbers).
//
// Exit code: 0 when nothing is wrong; 1 when a pane could not be opened or closed or a value was refused, with one of these first
// words on the line: `task-dir-bad` (the task folder is not strictly inside `<project>/.nexus/.local/`), `command-bad`, `id-bad`,
// `no-host`, `host-unavailable`, `open-failed` (`open-failed: summary (<host>)` for the summary pane; a detail `pane may be open, not recorded` says a pane may exist), `close-failed`,
// `watch-bad` (watch.json is not one this script wrote), `watch-locked` (another open or close runs), `watch-write-failed` (a pane
// is open or closed that watch.json does not say); 2 for bad input (the reason goes to stderr and nothing to stdout). Needs only Node. Every host program is started with `execFile` and an argument array, never through a shell.

import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

import { closeMode, detectMode, openMode } from './task-watch-panes.mts';
import { numbersOf, plan, SESSION_ID, taskDirProblem, UsageError, type Chosen, type Skipped } from './task-watch-select.mts';
import { plain } from './task-watch-steps.mts';
import { DEFAULT_LAST, DEFAULT_POLL_MS, poll, projectsFolder, start, stepLine, transcriptOf, waitingLine, type Follower } from './task-watch-stream.mts';

const USAGE = [
  'usage: task-watch.mts stream <task_dir> --agents <file> [--project <dir>] [--transcripts <dir>] [--last <n>] [--once | --wait] [<number>...]',
  '       task-watch.mts detect [--host <tmux|rex>]',
  '       task-watch.mts open <task_dir> --agents <file> --command <command> [--host <tmux|rex>] [--project <dir>] [<number>...]',
  '       task-watch.mts open <task_dir> --agents <file> --summary [--host <tmux|rex>] [--project <dir>] [<number>...]',
  '       task-watch.mts close <task_dir> [--project <dir>] [--summary | <number>...]',
].join('\n');

const VALUE_OPTIONS: Record<string, string[]> = {
  stream: ['agents', 'project', 'transcripts', 'last'],
  detect: ['host'],
  open: ['agents', 'project', 'host', 'command'],
  close: ['project'],
};
const FLAG_OPTIONS: Record<string, string[]> = { stream: ['once', 'wait'], detect: [], open: ['summary'], close: ['summary'] };
const NEEDED: Record<string, string[]> = { stream: ['agents'], detect: [], open: ['agents', 'command'], close: [] };

type Options = { mode: string; folder: string | undefined; numbers: number[]; values: Record<string, string>; flags: string[] };
type Io = { out: (text: string) => void; err: (text: string) => void };

function parseArgs(args: string[]): Options {
  const mode = args[0];
  if (mode === undefined) throw new UsageError('no mode given');
  if (!(mode in VALUE_OPTIONS)) throw new UsageError(`unknown mode ${JSON.stringify(mode.slice(0, 40))}`);
  const values: Record<string, string> = {};
  const flags: string[] = [];
  const words: string[] = [];
  const rest = args.slice(1);
  for (let index = 0; index < rest.length; index += 1) {
    const arg = rest[index]!;
    if (!arg.startsWith('--')) {
      words.push(arg);
      continue;
    }
    const name = arg.slice(2);
    if (FLAG_OPTIONS[mode]!.includes(name)) flags.push(name);
    else if (VALUE_OPTIONS[mode]!.includes(name)) {
      const value = rest[index + 1];
      if (value === undefined || value.startsWith('--')) throw new UsageError(`${arg} needs a value`);
      if (name in values) throw new UsageError(`${arg} is given twice`);
      values[name] = value;
      index += 1;
    } else throw new UsageError(`unknown option ${arg.slice(0, 40)} for ${mode}`);
  }
  const folder = mode === 'detect' ? undefined : words.shift();
  if (mode !== 'detect' && folder === undefined) throw new UsageError('no task folder given');
  if (mode === 'detect' && words.length > 0) throw new UsageError('detect takes no argument but --host');
  // `open --summary` runs the stream mode of this script and has no command to attach with.
  const needed = mode === 'open' && flags.includes('summary') ? ['agents'] : NEEDED[mode]!;
  for (const name of needed) {
    if (values[name] === undefined) throw new UsageError(`${mode} needs --${name} <${name === 'agents' ? 'file' : name}>`);
  }
  if (values.last !== undefined && !/^[0-9]{1,6}$/.test(values.last)) throw new UsageError('--last must be a whole number');
  if (flags.includes('once') && flags.includes('wait')) throw new UsageError('--wait follows until interrupted and --once ends at once: give one of them');
  return { mode, folder, numbers: numbersOf(words), values, flags };
}

const pollMs = (env: NodeJS.ProcessEnv): number => {
  const value = Number(env.NEXUS_TASK_WATCH_POLL_MS);
  return Number.isInteger(value) && value >= 10 && value <= 60000 ? value : DEFAULT_POLL_MS;
};

/** Waits `ms`, or until `signal` aborts. */
function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((done) => {
    const finish = (): void => {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      done();
    };
    const timer = setTimeout(finish, ms);
    signal.addEventListener('abort', finish, { once: true });
  });
}

/** The followers of the chosen sessions that have a transcript, and the sessions that have none, with the reason. */
function followersOf(chosen: Chosen[], projects: string, last: number): { followers: Follower[]; started: { task: string; steps: string[] }[]; skipped: Skipped[] } {
  const followers: Follower[] = [];
  const started: { task: string; steps: string[] }[] = [];
  const skipped: Skipped[] = [];
  for (const session of chosen) {
    const found = SESSION_ID.test(session.sessionId) ? transcriptOf(projects, session.cwd, session.sessionId) : null;
    if (found === null || 'skipped' in found) {
      skipped.push({ number: session.number, task: session.task, reason: found === null ? 'session id not valid' : found.skipped });
      continue;
    }
    const first = start(session.task, found.path, last);
    followers.push(first.follower);
    started.push({ task: session.task, steps: first.steps });
  }
  return { followers, started, skipped };
}

/**
 * Skip reasons that a later check can change: the session or the transcript is not there yet. `no session, state <state>` waits only
 * for the states in which a session can still start or be found: `imported` (`run` may still be writing the session into the
 * record), `running` and `needs-input`; `pr-open`, `done` and `failed` never get one. The others (no record, a finished session,
 * a link, a record that failed the check) stay as they are.
 */
const WAITS_FOR = /^(?:no session found|no session, state (?:imported|running|needs-input)|transcript missing)$/;

async function streamMode(options: Options, env: NodeJS.ProcessEnv, io: Io, signal: AbortSignal): Promise<number> {
  const project = resolve(options.values.project ?? process.cwd());
  const why = taskDirProblem(options.folder!, project);
  if (why !== null) {
    io.out(`task-dir-bad: ${plain(why)}\n`);
    return 1;
  }
  const chosen = plan(options.folder!, options.values.agents!, project, options.numbers);
  const last = options.values.last === undefined ? DEFAULT_LAST : Number(options.values.last);
  const projects = projectsFolder(options.values.transcripts, env);
  const { followers, started, skipped: lost } = followersOf(chosen.chosen, projects, last);
  const skipped = [...chosen.skipped, ...lost].sort((a, b) => a.number - b.number);
  io.out(skipped.map((entry) => `skipped: ${entry.task} (${entry.reason})\n`).join(''));
  const waiting = chosen.chosen.filter((session) => followers.some((follower) => follower.task === session.task)).map(waitingLine);
  const marks = waiting.filter((line): line is string => line !== null);
  const watched = followers.length;
  const once = options.flags.includes('once');
  // With --wait the tasks whose session or transcript is not there yet are looked at again on every poll.
  let pending = options.flags.includes('wait') ? skipped.filter((entry) => WAITS_FOR.test(entry.reason)).map((entry) => entry.number) : [];
  // The tasks that can no longer appear: counted in the last line.
  const gaveUp = new Set(skipped.filter((entry) => !pending.includes(entry.number)).map((entry) => entry.number));
  if (!once && watched > 0) io.out(`task-watch stream: following ${watched} sessions (Ctrl+C stops)\n`);
  if (!once && watched === 0 && pending.length > 0) io.out(`task-watch stream: waiting for ${pending.length} sessions (Ctrl+C stops)\n`);
  for (const entry of started) io.out(entry.steps.map((step) => `${stepLine(entry.task, step)}\n`).join(''));
  io.out(marks.map((line) => `${line}\n`).join(''));
  if (once || (watched === 0 && pending.length === 0)) {
    io.out(`task-watch stream: ${watched} sessions, ${skipped.length} skipped\n`);
    return 0;
  }
  let current = followers;
  while (!signal.aborted) {
    await sleep(pollMs(env), signal);
    current = current.map((follower) => {
      const { next, steps } = poll(follower);
      io.out(steps.map((step) => `${stepLine(next.task, step)}\n`).join(''));
      return next;
    });
    if (pending.length > 0) {
      const again = recheck(options.folder!, options.values.agents!, project, pending, projects, last);
      pending = again.pending;
      io.out(again.gone.map((entry) => `skipped: ${entry.task} (${entry.reason})\n`).join(''));
      for (const entry of again.gone) gaveUp.add(entry.number);
      for (const entry of again.started) io.out(`following: ${entry.task}\n${entry.steps.map((step) => `${stepLine(entry.task, step)}\n`).join('')}${entry.mark === null ? '' : `${entry.mark}\n`}`);
      current = [...current, ...again.followers];
      // Nothing is followed and nothing that is waiting can still appear: end as a stream without --wait does.
      if (current.length === 0 && pending.length === 0) {
        io.out(`task-watch stream: 0 sessions, ${gaveUp.size} skipped\n`);
        return 0;
      }
    }
  }
  return 0;
}

/**
 * The tasks that were waiting, looked at again: those whose session and transcript are there now are followed, the others stay
 * waiting while their reason is one a later check can change. The records and the agents file are read again; a file or a record that
 * cannot be read now leaves everything waiting.
 */
function recheck(folder: string, agents: string, project: string, pending: number[], projects: string, last: number): { followers: Follower[]; started: { task: string; steps: string[]; mark: string | null }[]; pending: number[]; gone: Skipped[] } {
  let chosen: ReturnType<typeof plan>;
  try {
    chosen = plan(folder, agents, project, pending);
  } catch (err) {
    if (!(err instanceof UsageError)) throw err;
    return { followers: [], started: [], pending, gone: [] };
  }
  const found = followersOf(chosen.chosen, projects, last);
  const marks = new Map(chosen.chosen.map((session) => [session.task, waitingLine(session)]));
  const left = [...chosen.skipped, ...found.skipped];
  const still = left.filter((entry) => WAITS_FOR.test(entry.reason)).map((entry) => entry.number);
  // A waiting task that is neither followed nor still waiting can no longer appear: it is named once, with its reason.
  const gone = left.filter((entry) => !WAITS_FOR.test(entry.reason)).sort((a, b) => a.number - b.number);
  return { followers: found.followers, started: found.started.map((entry) => ({ ...entry, mark: marks.get(entry.task) ?? null })), pending: still, gone };
}

/** Runs one command line (without `node` and the script path). Never throws for bad input: exit code 2 and the reason on stderr. */
async function main(args: string[], env: NodeJS.ProcessEnv, io: Io, signal: AbortSignal): Promise<number> {
  try {
    const options = parseArgs(args);
    if (options.mode === 'stream') return await streamMode(options, env, io, signal);
    if (options.mode === 'detect') return await detectMode(options, env, io);
    if (options.mode === 'open') return await openMode(options, env, io);
    if (options.mode === 'close') return await closeMode(options, env, io);
    throw new UsageError(`unknown mode ${options.mode}`);
  } catch (err) {
    if (!(err instanceof UsageError)) throw err;
    io.err(`task-watch: ${err.message}\n${USAGE}\n`);
    return 2;
  }
}

// True when this file is the entry point. An argv[1] that is not a real file (a program started as `node runner`) means it is not.
function isMain(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return import.meta.url === pathToFileURL(realpathSync(entry)).href;
  } catch {
    return false;
  }
}

if (isMain()) {
  const controller = new AbortController();
  process.once('SIGINT', () => controller.abort());
  process.once('SIGTERM', () => controller.abort());
  // A reader that closes the pipe (`| head`) ends the stream quietly.
  process.stdout.on('error', () => process.exit(0));
  const io: Io = { out: (text) => void (text !== '' && process.stdout.write(text)), err: (text) => void process.stderr.write(text) };
  process.exitCode = await main(process.argv.slice(2), process.env, io, controller.signal);
}

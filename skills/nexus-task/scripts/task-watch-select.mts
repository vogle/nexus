// Which task sessions to watch: the task records of `<task_dir>` (read through task-state.mts, the checks every stage uses), the
// sessions of `<command> agents --json --all` (a file the caller passes) and the task numbers the user named.
// Nothing here starts a process or writes a file.

import { lstatSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

import { readRecords, run as taskState, type TaskRecord } from './task-state.mts';

/** A session id, as `claude --bg` prints it and `claude agents` lists it: letters, digits, `-` and `_`, starting with a letter or digit. */
export const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const NUMBER = /^[1-9][0-9]{0,9}$/;
const MAX_BYTES = 5 * 1024 * 1024;
/** Record states whose session may still be running: the ones a watch without task numbers takes. */
const LIVE = new Set(['running', 'needs-input']);

/** Bad input: the message goes to stderr and the exit code is 2. */
export class UsageError extends Error {}

type Agent = { id: string; sessionId: string; name: string; cwd: string; state: string; waitingFor: string };
/** A session to watch. `id` is the one `<command> attach` takes. */
export type Chosen = { number: number; task: string; id: string; sessionId: string; cwd: string; state: string; waitingFor: string };
export type Skipped = { number: number; task: string; reason: string };
type Plan = { chosen: Chosen[]; skipped: Skipped[] };

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/**
 * Why the task folder may not be used, or null. The rule of the other stages (`task-state.mts settings`): the folder must be
 * strictly inside `<project>/.nexus/.local/` by real path, so a link that leads out, the project folder and every other folder
 * are refused; and the folder itself must not be a link.
 */
export function taskDirProblem(taskDir: string, project: string): string | null {
  const folder = resolve(taskDir);
  try {
    if (lstatSync(folder).isSymbolicLink()) return 'the task folder is a symbolic link';
  } catch {
    return 'the task folder does not exist';
  }
  const found = taskState(['settings', folder, '--project', resolve(project)]);
  if (found.code === 0) return null;
  return found.stdout.replace(/^\S+:\d+ settings-path-bad /, '').trim().slice(0, 300) || 'the task folder is not accepted';
}

/** The task numbers of the command line, sorted and without repeats; anything that is not a positive integer is bad input. */
export function numbersOf(words: string[]): number[] {
  const numbers = words.map((word) => {
    if (!NUMBER.test(word)) throw new UsageError(`${JSON.stringify(word.slice(0, 40))} is not a task number`);
    return Number(word);
  });
  return [...new Set(numbers)].sort((a, b) => a - b);
}

/** The sessions of the agents file: a list, or an object with an `agents` list (what `claude agents --json --all` prints). */
function readAgents(path: string): Agent[] {
  let raw: string;
  try {
    if (!statSync(path).isFile()) throw new UsageError(`${path} is not a file`);
    if (statSync(path).size > MAX_BYTES) throw new UsageError(`${path} is over 5 MiB`);
    raw = readFileSync(path, 'utf8');
  } catch (err) {
    if (err instanceof UsageError) throw err;
    throw new UsageError(`${path} cannot be read`);
  }
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new UsageError(`${path} is not valid JSON`);
  }
  const list = Array.isArray(data) ? data : isObject(data) && Array.isArray(data.agents) ? data.agents : null;
  if (list === null) throw new UsageError(`${path} must be a list of sessions, or an object with an agents list`);
  return list.filter(isObject).map((entry) => ({
    id: text(entry.id), sessionId: text(entry.sessionId), name: text(entry.name), cwd: text(entry.cwd),
    state: text(entry.state), waitingFor: text(entry.waitingFor),
  }));
}

/** The session of a record: by its id, else by the name `task-<number>` in the task's worktree of the project. */
function agentOf(record: TaskRecord, agents: Agent[], project: string): Agent | undefined {
  const { session, worktree, number } = record.fields;
  if (session !== undefined && session !== '') {
    const byId = agents.find((agent) => agent.id === session || agent.sessionId === session);
    if (byId !== undefined) return byId;
  }
  if (worktree === undefined || worktree === '') return undefined;
  const folder = resolve(project, worktree);
  return agents.find((agent) => agent.name === `task-${number}` && agent.cwd !== '' && resolve(agent.cwd) === folder);
}

/**
 * The sessions to watch among the records of `taskDir`. With task numbers those tasks are taken; without, every record that is
 * `running` or `needs-input`. A task with no usable record, no session, no running session is skipped with its reason. The record
 * must have passed the checks of task-state.mts (a record with a problem is not used).
 */
export function plan(taskDir: string, agentsFile: string, project: string, numbers: number[]): Plan {
  let found: ReturnType<typeof readRecords>;
  try {
    found = readRecords(taskDir);
  } catch (err) {
    throw new UsageError(err instanceof Error ? err.message : `${taskDir} cannot be read`);
  }
  const agents = readAgents(agentsFile);
  const broken = new Set(found.problems.map((problem) => problem.file));
  const byNumber = new Map<number, TaskRecord>();
  for (const record of found.records) byNumber.set(Number(record.fields.number), record);
  const wanted = numbers.length > 0
    ? numbers
    : [...byNumber.entries()].filter(([, record]) => !broken.has(record.file) && LIVE.has(record.fields.state ?? '')).map(([number]) => number).sort((a, b) => a - b);
  const result: Plan = { chosen: [], skipped: [] };
  for (const number of wanted) {
    const task = `task-${number}`;
    const skip = (reason: string): void => void result.skipped.push({ number, task, reason });
    const record = byNumber.get(number);
    if (record === undefined) { skip('no record'); continue; }
    if (broken.has(record.file)) { skip('record failed the check'); continue; }
    const state = record.fields.state ?? '';
    const session = record.fields.session ?? '';
    if (session === '') { skip(`no session, state ${state}`); continue; }
    const agent = agentOf(record, agents, resolve(project));
    if (agent === undefined) { skip('no session found'); continue; }
    if (agent.state === 'done') { skip('session finished'); continue; }
    result.chosen.push({ number, task, id: agent.id !== '' ? agent.id : agent.sessionId, sessionId: agent.sessionId, cwd: agent.cwd, state: agent.state, waitingFor: agent.waitingFor });
  }
  return result;
}

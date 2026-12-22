// The tmux adapter. A pane is opened beside the pane this session runs in (`$TMUX_PANE`) with `split-window`, and closed with
// `kill-pane` by its pane id. Every call names the socket of the server in `$TMUX` (`-S`), so it goes to the server this session
// runs in, and a pane is closed on the server that opened it. tmux runs the command directly, without a shell, when it gets it as
// separate arguments (an argument that ends with `;` is still read by tmux as a command separator, so `open` refuses one).

import { failureOf, findOnPath, openFailure, unrecorded } from './task-watch-exec.mts';
import type { Adapter, CloseResult, Ctx, Detection, OpenRequest, OpenResult, PaneRef } from './task-watch-hosts.mts';

const PANE = /^%[0-9]{1,9}$/;
/** The process id of the tmux server, the second part of `$TMUX` (`<socket path>,<server pid>,<session>`). */
const SERVER = /^[0-9]{1,9}$/;

async function detect(ctx: Ctx): Promise<Detection> {
  const tmux = ctx.env.TMUX;
  if (tmux === undefined || tmux === '') return { ok: false, evidence: 'TMUX is not set (not inside tmux)', info: {} };
  if (findOnPath('tmux', ctx.env) === null) return { ok: false, evidence: 'TMUX is set but tmux is not on PATH', info: {} };
  return { ok: true, evidence: 'TMUX is set and tmux is on PATH', info: {} };
}

/** The socket and the process id of the tmux server in a `$TMUX` value (`<socket path>,<server pid>,<session>`), or undefined. */
function serverOf(tmux: string | undefined): { socket: string; pid: string } | undefined {
  const found = /^(\/.+),([0-9]{1,9}),[0-9]{1,9}$/.exec(tmux ?? '');
  return found === null ? undefined : { socket: found[1]!, pid: found[2]! };
}

/** The arguments that send a tmux command to the server this session runs in, whatever the default socket of the environment is. */
const toServer = (server: { socket: string }): string[] => ['-S', server.socket];

async function open(ctx: Ctx, request: OpenRequest): Promise<OpenResult> {
  // tmux reads an argument that ends with `;` as the end of a command (man tmux), even when the command is given as separate arguments.
  const separator = request.argv.find((word) => word.endsWith(';'));
  if (separator !== undefined) return { ok: false, why: 'an argument of the pane command ends with ;, which tmux reads as a command separator, so no pane is opened' };
  // The pane is recorded with the pid of the tmux server, which `close` needs: without it nothing is opened.
  const server = serverOf(ctx.env.TMUX);
  if (server === undefined) return { ok: false, why: 'the tmux socket and server pid cannot be read from $TMUX, so no pane is opened' };
  // Beside the pane this session runs in, when tmux says which it is; the new pane does not take the focus (-d).
  const beside = ctx.env.TMUX_PANE !== undefined && PANE.test(ctx.env.TMUX_PANE) ? ['-t', ctx.env.TMUX_PANE] : [];
  const done = await ctx.run('tmux', [...toServer(server), 'split-window', '-d', '-P', '-F', '#{pane_id}', ...beside, '--', ...request.argv]);
  if (done.code !== 0) return { ok: false, why: openFailure(done, 'tmux') };
  const pane = done.stdout.trim();
  if (!PANE.test(pane)) return { ok: false, why: unrecorded('tmux printed no pane id') };
  return { ok: true, opened: { pane, scope: server.pid } };
}

async function close(ctx: Ctx, ref: PaneRef): Promise<CloseResult> {
  // Pane ids start again at %0 in a new tmux server: a pane recorded under another server, or under none, is not ours to close.
  if (ref.scope === undefined) return { result: 'failed', why: 'no tmux server is recorded for the pane, so it cannot be told to be ours' };
  const server = serverOf(ctx.env.TMUX);
  if (server === undefined || server.pid !== ref.scope) return { result: 'failed', why: 'the pane was opened under another tmux server; run close inside the tmux that opened it' };
  if (ctx.env.TMUX_PANE === ref.pane) return { result: 'failed', why: 'it is the pane this session runs in' };
  const done = await ctx.run('tmux', [...toServer(server), 'kill-pane', '-t', ref.pane]);
  if (done.code === 0) return { result: 'closed' };
  if (/can't find (?:pane|window|session)|no server running|error connecting to/i.test(done.stderr)) return { result: 'gone' };
  return { result: 'failed', why: failureOf(done) };
}

export const tmuxAdapter: Adapter = { name: 'tmux', validPane: (pane) => PANE.test(pane), validScope: (scope) => SERVER.test(scope), detect, open, close };

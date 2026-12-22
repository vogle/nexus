// The Rex adapter. `rex split` opens a block beside the one `rex whoami` names, and the API method `block.close` closes it by its
// block id in the session it was opened in. `--autostart=false` is on every call: a missing server is a finding, not something to
// start. Rex cannot tell which pane the main session is in, so the block `whoami` names is the visible tab's focused pane. The
// command is started directly (`--shell=none`), as the program and its arguments, with no shell to read them.

import { failureOf, findOnPath, openFailure, tail, unrecorded } from './task-watch-exec.mts';
import type { Adapter, CloseResult, Ctx, Detection, OpenRequest, OpenResult, PaneRef } from './task-watch-hosts.mts';

const SESSION = /^session:[0-9A-Za-z-]{1,64}$/;
const BLOCK = /^block:[0-9A-Za-z-]{1,64}$/;

async function detect(ctx: Ctx): Promise<Detection> {
  if (findOnPath('rex', ctx.env) === null) return { ok: false, evidence: 'rex is not on PATH', info: {} };
  const asked = await ctx.run('rex', ['--autostart=false', 'whoami', '--json']);
  if (asked.code !== 0) return { ok: false, evidence: `rex whoami did not answer (${asked.code === null ? asked.spawnError ?? 'no exit code' : `exit ${asked.code}`})`, info: {} };
  let who: unknown;
  try {
    who = JSON.parse(asked.stdout);
  } catch {
    return { ok: false, evidence: 'rex whoami did not print JSON', info: {} };
  }
  const session = typeof who === 'object' && who !== null ? (who as Record<string, unknown>).session_id : undefined;
  const block = typeof who === 'object' && who !== null ? (who as Record<string, unknown>).block_id : undefined;
  if (typeof session !== 'string' || typeof block !== 'string' || !SESSION.test(session) || !BLOCK.test(block)) {
    return { ok: false, evidence: `rex whoami names no session and block (${tail(asked.stdout, 60)})`, info: {} };
  }
  return { ok: true, evidence: 'rex whoami answered with a session and a block', info: { session, block } };
}

async function open(ctx: Ctx, request: OpenRequest): Promise<OpenResult> {
  const { session, block } = request.info;
  if (session === undefined || block === undefined) return { ok: false, why: 'no Rex session and block' };
  // To the right of the block `whoami` names, without taking the focus; the block of the new pane is `block_ids[0]` of the answer.
  const done = await ctx.run('rex', [
    '--autostart=false', 'split', '-s', session, '-b', block, '--split=right', '--focus=false', '--json', '--label', `task-${request.number}`,
    '--shell=none', '--', request.command, 'attach', request.id,
  ]);
  if (done.code !== 0) return { ok: false, why: openFailure(done, 'rex') };
  let created: unknown;
  try {
    created = JSON.parse(done.stdout);
  } catch {
    return { ok: false, why: unrecorded('rex split did not print JSON') };
  }
  const ids = typeof created === 'object' && created !== null ? (created as Record<string, unknown>).block_ids : undefined;
  const pane = Array.isArray(ids) ? ids[0] : undefined;
  // The answer also names the block that was split: that one is the user's, never recorded.
  if (typeof pane !== 'string' || !BLOCK.test(pane) || pane === block) return { ok: false, why: unrecorded('rex split named no new block') };
  return { ok: true, opened: { pane, scope: session } };
}

/** The blocks this session runs in, as far as Rex says: `$REX_BLOCK` and the block `rex whoami` names. */
async function ownBlocks(ctx: Ctx): Promise<string[]> {
  const own = ctx.env.REX_BLOCK !== undefined && BLOCK.test(ctx.env.REX_BLOCK) ? [ctx.env.REX_BLOCK] : [];
  const who = await detect(ctx);
  return who.info.block === undefined ? own : [...own, who.info.block];
}

async function close(ctx: Ctx, ref: PaneRef): Promise<CloseResult> {
  if (ref.scope === undefined) return { result: 'failed', why: 'no Rex session is recorded for the block' };
  if ((await ownBlocks(ctx)).includes(ref.pane)) return { result: 'failed', why: 'it is the pane this session runs in' };
  const done = await ctx.run('rex', ['--autostart=false', 'api', 'call', '-s', ref.scope, 'block.close', JSON.stringify({ block_id: ref.pane })]);
  if (done.code === 0) return { result: 'closed' };
  if (/not_found|not found/i.test(`${done.stderr}\n${done.stdout}`)) return { result: 'gone' };
  return { result: 'failed', why: failureOf(done) };
}

export const rexAdapter: Adapter = { name: 'rex', validPane: (pane) => BLOCK.test(pane), validScope: (scope) => SESSION.test(scope), detect, open, close };

// The hosts that can show a task session in a pane of their own: tmux and Rex. Each host is an adapter with the same three parts,
// `detect`, `open` and `close`, kept in task-watch-host-<name>.mts, so that another host can be added with one more file; this file
// holds what they share and the order in which `detect` asks them (SPEC-20261221-task-watch REQ-4). `detect` starts no server and
// no app: tmux is told by `$TMUX` and the PATH alone, and Rex is asked with `--autostart=false`.

import { rexAdapter } from './task-watch-host-rex.mts';
import { tmuxAdapter } from './task-watch-host-tmux.mts';
import type { Runner } from './task-watch-exec.mts';

export type HostName = 'tmux' | 'rex';
/** The hosts in the order `detect` asks them. */
const HOSTS: readonly HostName[] = ['tmux', 'rex'];

export type Ctx = { env: NodeJS.ProcessEnv; run: Runner };
/** What `detect` found: whether the host can be used, the evidence for it, and what `open` needs from it (a Rex session and block). */
export type Detection = { ok: boolean; evidence: string; info: Record<string, string> };
/** What a pane runs: `argv` is the program and its arguments, started without a shell; `label` names the pane where the host has labels. */
export type OpenRequest = { label: string; argv: string[]; info: Record<string, string> };
/** A pane that is open: its id in the host and, where the host needs one to close it, the scope it belongs to. */
type Opened = { pane: string; scope?: string };
export type OpenResult = { ok: true; opened: Opened } | { ok: false; why: string };
export type PaneRef = { pane: string; scope?: string };
export type CloseResult = { result: 'closed' | 'gone' } | { result: 'failed'; why: string };

export interface Adapter {
  name: HostName;
  /** True when `pane` has the form of a pane id of this host: only such an id is ever passed to it. */
  validPane(pane: string): boolean;
  validScope(scope: string): boolean;
  /** Whether the host can be used here. Starts no server and no app. */
  detect(ctx: Ctx): Promise<Detection>;
  open(ctx: Ctx, request: OpenRequest): Promise<OpenResult>;
  close(ctx: Ctx, ref: PaneRef): Promise<CloseResult>;
}

export const ADAPTERS: Record<HostName, Adapter> = { tmux: tmuxAdapter, rex: rexAdapter };

export const isHost = (value: string): value is HostName => (HOSTS as readonly string[]).includes(value);

type Found = { host: HostName | 'stream'; lines: string[]; info: Record<string, string> };

/**
 * The host to use. With `forced` only that host is asked; otherwise each host in turn until one answers, and `stream` when none
 * does. `lines` holds the evidence of every host asked, as `<host>: <evidence>`.
 */
export async function detectHost(ctx: Ctx, forced?: HostName): Promise<Found> {
  const lines: string[] = [];
  for (const name of forced === undefined ? HOSTS : [forced]) {
    const found = await ADAPTERS[name].detect(ctx);
    lines.push(`${name}: ${found.evidence}`);
    if (found.ok) return { host: name, lines, info: found.info };
  }
  return { host: 'stream', lines, info: {} };
}

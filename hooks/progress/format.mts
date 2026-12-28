// Pure text helpers of the agent progress mod. It is bundled into a Claude Code hooks module, so it calls no engine
// function and imports nothing.

export type Lang = 'ko' | 'ja' | 'en';

export type Stage = {
  expires: number;
  branch: string;
  checks: string;
  pack: string;
  stage: string;
  title: string;
  progress: string;
  note: string;
};

/** What the agent line takes of an agent of `$.agent.list()`. */
export type Agent = {
  type: string;
  status: string;
  label: string;
  startTime: number;
};

export type Row = {
  type: string;
  status: string;
  label: string;
  model?: string;
  effort?: string | number;
  tokens: number;
  elapsedMs: number;
  quietMs: number;
};

type Words = {
  agents: (count: number) => string;
  quiet: (minutes: number) => string;
  waiting: string;
  failed: string;
  stopped: string;
  completed: string;
};

export const QUIET_LIMIT_MS = 3 * 60_000;
const NAME_WIDTH = 14;
/** How many agents the agent line names; the rest are counted. */
const NAMED_AGENTS = 3;
const LIVE_STATUSES: ReadonlySet<string> = new Set(['pending', 'running', 'waiting']);
// WRAP_TAG of skills/nexus/scripts/state.mjs, which install-statusline puts in the command it writes.
const WRAP_TAG = '# nexus-wrap:';

const WORDS: Readonly<Record<Lang, Words>> = {
  ko: {
    agents: (count) => `에이전트 ${count}개`,
    quiet: (minutes) => `${minutes}분째 변화 없음`,
    waiting: '대기 중',
    failed: '실패',
    stopped: '중단됨',
    completed: '완료',
  },
  ja: {
    agents: (count) => `エージェント ${count}件`,
    quiet: (minutes) => `${minutes}分間変化なし`,
    waiting: '待機中',
    failed: '失敗',
    stopped: '中断',
    completed: '完了',
  },
  en: {
    agents: (count) => `${count} ${count === 1 ? 'agent' : 'agents'}`,
    quiet: (minutes) => `no change for ${minutes}m`,
    waiting: 'waiting',
    failed: 'failed',
    stopped: 'stopped',
    completed: 'completed',
  },
};

const CHECK_MARKS: ReadonlyMap<string, string> = new Map([['pass', '✅'], ['fail', '❌'], ['running', '⏳']]);

const sgr = (code: string, text: string): string => `\u001b[${code}m${text}\u001b[0m`;

/**
 * For every text the module did not write: control characters, format characters (direction marks, zero-width ones)
 * and line breaks become one space, the characters clean() of skills/nexus/scripts/state.mjs replaces.
 */
export const oneLine = (text: string): string =>
  text.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, ' ').replace(/ {2,}/g, ' ').trim();

export const shortType = (type: string): string => oneLine(type).replace(/^nexus:/, '');

/** claude-sonnet-5-6 -> sonnet 5.6; an unknown shape is shown as it is. */
export const shortModel = (model: string): string => {
  const found = /claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?!\d)/.exec(model);
  if (!found) return oneLine(model);
  return `${found[1]} ${found[2]}${found[3] ? `.${found[3]}` : ''}`;
};

export const duration = (ms: number): string => {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(seconds / 60);
  if (minutes === 0) return `${seconds}s`;
  if (minutes < 60) return `${minutes}m${String(seconds % 60).padStart(2, '0')}s`;
  return `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, '0')}m`;
};

export const tokens = (count: number): string => {
  if (count < 1000) return String(count);
  if (count < 999_500) return `${Math.round(count / 1000)}k`;
  return `${(count / 1_000_000).toFixed(1)}M`;
};

export const isEnded = (status: string): boolean => status === 'completed' || status === 'failed' || status === 'killed';

const note = (row: Row, lang: Lang): string => {
  const words = WORDS[lang];
  if (row.status === 'failed') return sgr('38;5;203', `❌ ${words.failed}`);
  if (row.status === 'killed') return sgr('38;5;203', `❌ ${words.stopped}`);
  if (row.status === 'completed') return sgr('38;5;114', `✅ ${words.completed}`);
  if (row.status === 'waiting') return sgr('38;5;221', `⏸️ ${words.waiting}`);
  if (row.status === 'running' && row.quietMs >= QUIET_LIMIT_MS) {
    return sgr('38;5;221', `⚠️ ${words.quiet(Math.floor(row.quietMs / 60_000))}`);
  }
  return '';
};

/** The label goes last: the row is cut at its edge, and the label is longest. */
export const agentBody = (row: Row, lang: Lang): string => {
  const model = row.model ? shortModel(row.model) : '';
  const effort = row.effort === undefined ? '' : oneLine(String(row.effort));
  const engine = [model, effort].filter(Boolean).join('·');
  return [
    sgr('1;38;5;141', shortType(row.type).padEnd(NAME_WIDTH)),
    engine && sgr('38;5;75', engine),
    sgr('38;5;179', duration(row.elapsedMs)),
    row.tokens > 0 && sgr('38;5;245', tokens(row.tokens)),
    note(row, lang),
    oneLine(row.label),
  ]
    .filter(Boolean)
    .join(' · ');
};

/** The agents still at work, newest first; an idle or ended one is left out. */
export const liveAgents = (agents: readonly Agent[]): Agent[] =>
  agents.filter((agent) => LIVE_STATUSES.has(agent.status)).sort((a, b) => b.startTime - a.startTime);

/** The line above the prompt for the agents at work, or null when there is none. */
export const agentLine = (agents: readonly Agent[], nowMs: number, lang: Lang): string | null => {
  const live = liveAgents(agents);
  if (live.length === 0) return null;
  const named = live.slice(0, NAMED_AGENTS).map((agent) => `${shortType(agent.type)} ${duration(nowMs - agent.startTime)}`);
  const unnamed = live.length - named.length;
  const label = live.length === 1 ? oneLine(live[0]!.label) : '';
  return [`🚀 ${WORDS[lang].agents(live.length)}`, ...named, unnamed > 0 && `+${unnamed}`, label].filter(Boolean).join(' · ');
};

// A `conversation` line of the block, its value plain or quoted, with an optional comment.
const CONVERSATION = /^conversation:\s+(["']?)(ko|ja|en)\1(?:\s+#.*)?\s*$/;

/** The language of `conversation` under the top-level `language:` block of .nexus/project.yaml, English by default. */
export const languageOf = (projectYaml: string | null): Lang => {
  const lines = (projectYaml ?? '').split(/\r?\n/);
  const start = lines.findIndex((line) => /^language:\s*(#.*)?$/.test(line));
  if (start < 0) return 'en';
  const rest = lines.slice(start + 1).filter((line) => !/^\s*(#.*)?$/.test(line));
  const end = rest.findIndex((line) => !/^\s/.test(line));
  const block = end < 0 ? rest : rest.slice(0, end);
  // Only the block's own keys: a deeper line keeps some of its indent and does not match.
  const indent = /^\s*/.exec(block[0] ?? '')?.[0].length ?? 0;
  const found = block.map((line) => CONVERSATION.exec(line.slice(indent))).find((match) => match !== null);
  return (found?.[2] as Lang | undefined) ?? 'en';
};

/** Whether the status line of a settings file is the one `state.mjs install-statusline` wrote. */
export const hasNexusStatusLine = (settingsLocalJson: string | null): boolean => {
  if (settingsLocalJson === null) return false;
  try {
    const command: unknown = JSON.parse(settingsLocalJson)?.statusLine?.command;
    return typeof command === 'string' && command.split('\n').some((line) => line.startsWith(WRAP_TAG));
  } catch {
    return false; // not JSON, so it holds no status line
  }
};

/**
 * The git folder a worktree's `.git` file names. A relative one is appended to root and left for the file system to
 * resolve, so `..` behind a symlink means what it means to git.
 */
export const gitDirOf = (dotGitFile: string, root: string): string | null => {
  const path = /^gitdir:[ \t]*(.+)$/.exec(dotGitFile.trim())?.[1];
  if (!path) return null;
  return /^([\\/]|[A-Za-z]:[\\/])/.test(path) ? path : `${root.replace(/[\\/]+$/, '')}/${path}`;
};

/** The branch HEAD points at, or null when it is detached or missing. */
export const branchOf = (headText: string | null): string | null =>
  /^ref: refs\/heads\/(.+)$/.exec(headText?.trim() ?? '')?.[1] ?? null;

/**
 * The line file of skills/nexus/scripts/state.mjs: eight lines, the last one a note, empty when there is none. The
 * branch is not drawn: it stays as state.mjs wrote it, so that it can equal what branchOf reads from HEAD.
 */
export const parseStage = (text: string): Stage | null => {
  const lines = text.split('\n');
  const [expires, , checks, pack, stage, title, progress, note] = lines.map(oneLine);
  const branch = (lines[1] ?? '').replace(/\r$/, '');
  if (!expires || !/^\d+$/.test(expires) || !pack || !stage) return null;
  return {
    expires: Number(expires),
    branch,
    checks: checks ?? '',
    pack,
    stage,
    title: title ?? '',
    progress: progress ?? '',
    note: note ?? '',
  };
};

export const isCurrent = (stage: Stage, nowMs: number, branch: string | null): boolean =>
  nowMs / 1000 < stage.expires && (!stage.branch || branch === null || branch === stage.branch);

/** Ten squares for "done/total …", or nothing when the text holds no usable numbers. */
export const bar = (progress: string): string => {
  const found = /^(\d+)\/(\d+)/.exec(progress);
  const done = Number(found?.[1]);
  const total = Number(found?.[2]);
  if (!Number.isFinite(done) || !Number.isFinite(total) || total === 0) return '';
  const filled = Math.min(10, Math.floor((done / total) * 10));
  return '🟪'.repeat(filled) + '⬜'.repeat(10 - filled);
};

export const checkMark = (checks: string): string => CHECK_MARKS.get(checks) ?? '';

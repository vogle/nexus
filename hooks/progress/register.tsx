// The agent progress mod (SPEC-20261228-agent-progress): each agent's model, time, tokens and current work on its
// row, and the Nexus stage above the prompt. Display only: it reads files and draws.

import type { EngineInterface, Register } from 'claude-code'

import {
  agentBody,
  bar,
  branchOf,
  checkMark,
  gitDirOf,
  hasNexusStatusLine,
  isCurrent,
  isEnded,
  languageOf,
  parseStage,
} from './format.mts'
import type { Lang, Stage } from './format.mts'

const TICK_MS = 5000

type Shown = { rows: boolean; stageLine: boolean }
type Seen = { status: string; tokens: number; changedAt: number; endedAt?: number; isLive: boolean }

const readOrNull = async ($: EngineInterface, path: string) => {
  try {
    return await $.fs.read(path)
  } catch {
    return null // A missing file is the usual case: no stage is running, or there is no setting.
  }
}

const currentBranch = async ($: EngineInterface, root: string) => {
  const head = await readOrNull($, `${root}/.git/HEAD`)
  if (head !== null) return branchOf(head)
  // In a worktree `.git` is a file that names the git folder.
  const dotGit = await readOrNull($, `${root}/.git`)
  const gitDir = dotGit === null ? null : gitDirOf(dotGit, root)
  return gitDir === null ? null : branchOf(await readOrNull($, `${gitDir}/HEAD`))
}

const readStage = async ($: EngineInterface, root: string): Promise<Stage | null> => {
  // The Nexus status line shows the same values.
  if (hasNexusStatusLine(await readOrNull($, `${root}/.claude/settings.local.json`))) return null
  const id = await $.session.id()
  const text = await readOrNull($, `${root}/.nexus/.local/state/${id}.line`)
  const stage = text === null ? null : parseStage(text)
  if (stage === null) return null
  const isShown = isCurrent(stage, await $.clock.now(), await currentBranch($, root))
  return isShown ? stage : null
}

// Module state: starts over on a reload, which only resets the quiet timers.
let stage: Stage | null = null
let lang: Lang = 'en'
let seen: ReadonlyMap<string, Seen> = new Map()

const tick = async ($: EngineInterface, shown: Shown) => {
  const root = await $.session.root()
  const latestStage = shown.stageLine ? await readStage($, root) : null
  const latestLang = shown.rows ? languageOf(await readOrNull($, `${root}/.nexus/project.yaml`)) : 'en'
  const isChanged = latestLang !== lang || JSON.stringify(latestStage) !== JSON.stringify(stage)
  stage = latestStage
  lang = latestLang
  // A live row is redrawn for its quiet mark even when no file changed.
  if (isChanged || [...seen.values()].some(one => one.isLive)) {
    $.ui.invalidate('ui.render')
  }
}

export const register: Register = (on, options) => {
  const shown: Shown = { rows: options.agent_rows !== false, stageLine: options.stage_line !== false }

  on('session.start', async ($, e, next) => {
    const result = await next(e)
    if (shown.rows || shown.stageLine) {
      await tick($, shown)
      $.clock.every(TICK_MS, () => tick($, shown))
    }
    return result
  })

  on('ui.render', { component: 'AgentRow' }, async ($, e, next) => {
    if (!shown.rows) return next(e)
    const agent = e.props
    const now = await $.clock.now()
    const before = seen.get(agent.id)
    const isDone = isEnded(agent.status)
    // Time spent waiting or ended is not quiet time of the run that follows.
    const isResumed = agent.status === 'running' && before?.status !== 'running'
    const current: Seen = {
      status: agent.status,
      tokens: agent.tokenCount,
      changedAt: !isResumed && before?.tokens === agent.tokenCount ? before.changedAt : now,
      endedAt: isDone ? (before?.endedAt ?? now) : undefined,
      isLive: !isDone,
    }
    const kept = [...seen].filter(([id]) => agent.rowIds.includes(id))
    seen = new Map([...kept, [agent.id, current]])

    const body = agentBody(
      {
        type: agent.type,
        status: agent.status,
        label: agent.label,
        model: agent.model,
        effort: agent.effort,
        tokens: agent.tokenCount,
        elapsedMs: (current.endedAt ?? now) - agent.startTime,
        quietMs: now - current.changedAt,
      },
      lang,
    )
    return next({ ...e, props: { ...agent, body } })
  })

  on('ui.render', { component: 'AbovePrompt' }, ($, e, next) => {
    if (stage === null || e.props.hasSurvey) return next(e)
    const { Box, Text } = $.ui.resolve(e)
    const squares = bar(stage.progress)
    return (
      <Box gap={1}>
        <Text bold color="ansi256(141)">{`💠 ${stage.pack}`}</Text>
        <Text bold color="ansi256(75)">{stage.stage}</Text>
        <Text wrap="truncate-end">
          {[stage.title, squares, stage.progress, checkMark(stage.checks)].filter(Boolean).join('  ')}
        </Text>
      </Box>
    )
  })
}

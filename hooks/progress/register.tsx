// The agent progress mod (SPEC-20261228-agent-progress, SPEC-20261228-running-line): each agent's model, time, tokens
// and current work on its row, and above the prompt the Nexus stage and the agents at work. Display only: it reads
// files and the agent list, and draws.

import type { EngineInterface, Register } from 'claude-code'

import {
  agentBody,
  agentLine,
  bar,
  branchOf,
  checkMark,
  gitDirOf,
  hasNexusStatusLine,
  isCurrent,
  isEnded,
  languageOf,
  liveAgents,
  parseStage,
} from './format.mts'
import type { Agent, Lang, Stage } from './format.mts'

const TICK_MS = 5000

type Shown = { rows: boolean; stageLine: boolean; agentLine: boolean }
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

const readAgents = async ($: EngineInterface): Promise<Agent[]> => {
  try {
    return liveAgents(await $.agent.list())
  } catch {
    return [] // An older Claude Code has no such call, or refuses it: no agent line, and the stage line stays.
  }
}

// Module state: starts over on a reload, which only resets the quiet timers.
let stage: Stage | null = null
let agents: readonly Agent[] = []
let lang: Lang = 'en'
let seen: ReadonlyMap<string, Seen> = new Map()

const tick = async ($: EngineInterface, shown: Shown) => {
  const root = await $.session.root()
  const latestStage = shown.stageLine ? await readStage($, root) : null
  const latestAgents = shown.agentLine ? await readAgents($) : []
  const hasWords = shown.rows || shown.agentLine
  const latestLang = hasWords ? languageOf(await readOrNull($, `${root}/.nexus/project.yaml`)) : 'en'
  const isChanged = latestLang !== lang || JSON.stringify(latestStage) !== JSON.stringify(stage)
  // The agent line's times move on every tick, and the tick after the last agent takes the line away.
  const hasAgentLine = latestAgents.length > 0 || agents.length > 0
  stage = latestStage
  agents = latestAgents
  lang = latestLang
  // A live row is redrawn for its quiet mark even when no file changed.
  if (isChanged || hasAgentLine || [...seen.values()].some(one => one.isLive)) {
    $.ui.invalidate('ui.render')
  }
}

export const register: Register = (on, options) => {
  const shown: Shown = {
    rows: options.agent_rows !== false,
    stageLine: options.stage_line !== false,
    agentLine: options.agent_line !== false,
  }

  on('session.start', async ($, e, next) => {
    const result = await next(e)
    if (shown.rows || shown.stageLine || shown.agentLine) {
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

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    const current = stage
    const line = agents.length > 0 ? agentLine(agents, await $.clock.now(), lang) : null
    if (current === null && line === null) return next(e)
    const { Box, Text } = $.ui.resolve(e)
    return (
      <Box flexDirection="column">
        {current !== null && (
          <Box gap={1}>
            <Box flexShrink={0}>
              <Text bold color="ansi256(141)">{`💠 ${current.pack}`}</Text>
            </Box>
            <Box flexShrink={0}>
              <Text bold color="ansi256(75)">{current.stage}</Text>
            </Box>
            <Text wrap="truncate-end">
              {[current.title, bar(current.progress), current.progress, checkMark(current.checks), current.note]
                .filter(Boolean)
                .join('  ')}
            </Text>
          </Box>
        )}
        {line !== null && <Text wrap="truncate-end">{line}</Text>}
      </Box>
    )
  })
}

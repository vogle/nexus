// Tests for the agent progress mod, hooks/progress/register.tsx (SPEC-20261228-agent-progress).
// Run: claude plugin test .

import { expect, mock, test } from 'claude-code/testing'

const SPEC = 'SPEC-20261228-agent-progress'
const NOW = 1_000_000
const LINE_PATH = '/p/.nexus/.local/state/s1.line'
const YAML_PATH = '/p/.nexus/project.yaml'
const SETTINGS_PATH = '/p/.claude/settings.local.json'
const HEAD_PATH = '/p/.git/HEAD'

const ENGINE_BAND = 'engine band'
// Expires 2000 s after the epoch; the mocked clock starts at 1000 s.
const LINE = '2000\nmain\npass\nDEV\nBUILD\nAdd retries\n2/5 slices\n\n'
const squares = (filled: number) => '🟪'.repeat(filled) + '⬜'.repeat(10 - filled)
// The band holds one row per plugin: the mod's stage row, then the one beneath.
const stageText = (progress: string, filled: number) =>
  `💠 DEV|BUILD|Add retries  ${squares(filled)}  ${progress}  ✅|${ENGINE_BAND}`

const VALID = { [LINE_PATH]: LINE, [HEAD_PATH]: 'ref: refs/heads/main\n' }

const BAND = {
  plugin: 'nexus', component: 'AbovePrompt', surface: 'terminal',
  props: { hasSurvey: false, isCollapsed: false, isWorking: true, maxRows: 10, bodyColumns: 100, scroll: { offset: 0, bodyRows: 10 }, view: {} },
} as const

const AGENT = {
  id: 'a1', type: 'nexus:dev-builder', status: 'running', kind: 'local_agent', taskStatus: 'running',
  label: 'Writing the test', startTime: NOW - 192_000, cwd: '/p', model: 'claude-sonnet-5-6', effort: 'high',
  tokenCount: 48_200, tokenSamples: [48_200] as number[], hasRow: true, rowIds: ['a1'] as string[], isHidden: false, description: 'x',
} as const

const START = { cwd: '/p', surface: 'terminal', isInteractive: true } as const

// The row as a reader sees it: without the module's own colors and the name padding.
const plain = (text: string) => text.replace(/\u001b\[[0-9;]*m/g, '').replace(/ {2,}/g, ' ')

const textOf = (node: any): string =>
  typeof node === 'string' ? node : (node.children ?? []).map(textOf).join('|')

/** The engine beneath the mod: a session in /p over the given files, and its own band and row. */
const serve = (on: any, files: Readonly<Record<string, string>>) => {
  const disk = { files, row: undefined as any, reads: [] as string[] }
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('session.root', () => ({ value: '/p' }))
  on('session.id', () => ({ value: 's1' }))
  on('fs.read', (_: any, e: any) => {
    disk.reads = [...disk.reads, e.path]
    const text = disk.files[e.path]
    return text === undefined ? { deny: 'failed: ENOENT' } : { value: text }
  })
  on('ui.render', { component: 'AbovePrompt' }, ($: any, e: any) => {
    const { Text } = $.ui.resolve(e)
    return <Text>{ENGINE_BAND}</Text>
  })
  on('ui.render', { component: 'AgentRow' }, ($: any, e: any) => {
    disk.row = e.props
    const { Text } = $.ui.resolve(e)
    return <Text>engine row</Text>
  })
  return disk
}

const band = async ($: any) => {
  const ui = await $.ui.mount(BAND)
  const text = textOf(await ui.drawn())
  await ui.unmount()
  return text
}

/** The props the engine's row gets after the mod. */
const rowProps = async ($: any, disk: ReturnType<typeof serve>, change: object = {}) => {
  const props = { ...AGENT, ...change }
  const ui = await $.ui.mount({ plugin: 'nexus', component: 'AgentRow', surface: 'terminal', requestId: props.id, props })
  await ui.unmount()
  return disk.row
}

const row = async ($: any, disk: ReturnType<typeof serve>, change: object = {}) =>
  plain((await rowProps($, disk, change)).body ?? '')

const body = (mark: string, time = '3m12s', count = '48k') =>
  ['dev-builder', 'sonnet 5.6·high', time, count, mark, 'Writing the test'].filter(Boolean).join(' · ')

test(`${SPEC} AC-1: the row hook hands the engine a body`, async ($, on) => {
  mock.clock(on, { now: NOW })
  const disk = serve(on, {})
  await $.session.start(START)
  expect(await row($, disk)).toBe(body(''))
  expect(await row($, disk, { model: undefined, effort: undefined })).toBe('dev-builder · 3m12s · 48k · Writing the test')
})

test(`${SPEC} AC-1: with agent_rows off the engine's own row is passed on unchanged`, { options: { agent_rows: false } }, async ($, on) => {
  mock.clock(on, { now: NOW })
  const disk = serve(on, VALID)
  await $.session.start(START)
  expect(await rowProps($, disk)).toEqual(AGENT)
  expect(await rowProps($, disk, { body: 'settings body' })).toEqual({ ...AGENT, body: 'settings body' })
  // The other option is still on.
  expect(await band($)).toBe(stageText('2/5 slices', 4))
})

test(`${SPEC} AC-3: the quiet mark comes at 3 minutes and leaves with new tokens`, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const disk = serve(on, {})
  await $.session.start(START)
  const at = { startTime: NOW }
  const mark = '⚠️ no change for 3m'
  expect(await row($, disk, at)).toBe(body('', '0s'))
  await clock.advance(179_000)
  expect(await row($, disk, at)).toBe(body('', '2m59s'))
  await clock.advance(1000)
  expect(await row($, disk, at)).toBe(body(mark, '3m00s'))
  // Still running: only the token count changes, so nothing but the new count can remove the mark.
  const more = { ...at, tokenCount: 49_000 }
  expect(await row($, disk, more)).toBe(body('', '3m00s', '49k'))
  // The timer counts from that change, not from the first sight of the agent.
  await clock.advance(179_000)
  expect(await row($, disk, more)).toBe(body('', '5m59s', '49k'))
  await clock.advance(1000)
  expect(await row($, disk, more)).toBe(body(mark, '6m00s', '49k'))
})

test(`${SPEC} AC-3: a waiting agent never gets the quiet mark`, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const disk = serve(on, {})
  await $.session.start(START)
  const at = { startTime: NOW }
  const waiting = { ...at, status: 'waiting' }
  await row($, disk, at)
  await clock.advance(180_000)
  expect(await row($, disk, at)).toBe(body('⚠️ no change for 3m', '3m00s'))
  expect(await row($, disk, waiting)).toBe(body('⏸️ waiting', '3m00s'))
  await clock.advance(180_000)
  expect(await row($, disk, waiting)).toBe(body('⏸️ waiting', '6m00s'))
})

for (const status of ['completed', 'waiting']) {
  test(`${SPEC} AC-3: an agent ${status} for 10 minutes and running again starts the quiet time anew`, async ($, on) => {
    const clock = mock.clock(on, { now: NOW })
    const disk = serve(on, {})
    await $.session.start(START)
    const at = { startTime: NOW }
    await row($, disk, at)
    await row($, disk, { ...at, status })
    await clock.advance(600_000)
    await row($, disk, { ...at, status })
    expect(await row($, disk, at)).toBe(body('', '10m00s'))
    await clock.advance(179_000)
    expect(await row($, disk, at)).toBe(body('', '12m59s'))
    await clock.advance(1000)
    expect(await row($, disk, at)).toBe(body('⚠️ no change for 3m', '13m00s'))
  })
}

test(`${SPEC} AC-3: the tick redraws a live row, with the stage line off too`, { options: { stage_line: false } }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const disk = serve(on, {})
  await $.session.start(START)
  const ui = await $.ui.mount({ plugin: 'nexus', component: 'AgentRow', surface: 'terminal', requestId: 'a1', props: AGENT })
  await clock.advance(180_000)
  expect(plain(disk.row.body)).toBe(body('⚠️ no change for 3m', '6m12s'))
  await ui.unmount()
})

test(`${SPEC} AC-4: an ended agent keeps the time it was first seen ended`, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const disk = serve(on, {})
  await $.session.start(START)
  const failed = { status: 'failed' }
  expect(await row($, disk, failed)).toBe(body('❌ failed'))
  await clock.advance(30_000)
  expect(await row($, disk, failed)).toBe(body('❌ failed'))
  // A running one, for the other direction.
  expect(await row($, disk, { id: 'a2', rowIds: ['a1', 'a2'] })).toBe(body('', '3m42s'))
  expect(await row($, disk, { ...failed, rowIds: ['a1', 'a2'] })).toBe(body('❌ failed'))
})

test(`${SPEC} AC-4: an agent that leaves the list is forgotten`, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const disk = serve(on, {})
  await $.session.start(START)
  const done = { status: 'completed' }
  expect(await row($, disk, done)).toBe(body('✅ completed'))
  await row($, disk, { id: 'a2', rowIds: ['a2'] })
  await clock.advance(30_000)
  expect(await row($, disk, { ...done, rowIds: ['a1', 'a2'] })).toBe(body('✅ completed', '3m42s'))
})

test(`${SPEC} AC-5: the stage line follows the file within 5 seconds`, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const disk = serve(on, VALID)
  await $.session.start(START)
  expect(await band($)).toBe(stageText('2/5 slices', 4))
  disk.files = { ...VALID, [LINE_PATH]: LINE.replace('2/5', '3/5') }
  await clock.advance(4999)
  expect(await band($)).toBe(stageText('2/5 slices', 4))
  await clock.advance(1)
  expect(await band($)).toBe(stageText('3/5 slices', 6))
  disk.files = { [HEAD_PATH]: VALID[HEAD_PATH] }
  await clock.advance(5000)
  expect(await band($)).toBe(ENGINE_BAND)
})

test(`${SPEC} AC-5: a shown stage is redrawn when it changes`, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const disk = serve(on, VALID)
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  disk.files = { ...VALID, [LINE_PATH]: LINE.replace('2/5', '3/5') }
  await clock.advance(5000)
  expect(textOf(await ui.drawn())).toBe(stageText('3/5 slices', 6))
  await ui.unmount()
})

test(`${SPEC} AC-5: a survey keeps the engine's band`, async ($, on) => {
  mock.clock(on, { now: NOW })
  serve(on, VALID)
  await $.session.start(START)
  const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, hasSurvey: true } })
  expect(textOf(await ui.drawn())).toBe(ENGINE_BAND)
  await ui.unmount()
})

test(`${SPEC} AC-5: with stage_line off no line is drawn and no stage file is read`, { options: { stage_line: false } }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const disk = serve(on, VALID)
  await $.session.start(START)
  await clock.advance(5000)
  expect(await band($)).toBe(ENGINE_BAND)
  expect(disk.reads.filter(path => path !== YAML_PATH)).toEqual([])
  // The rows are still the mod's.
  expect(await row($, disk)).toBe(body('', '3m17s'))
})

const HIDDEN: ReadonlyArray<readonly [string, Readonly<Record<string, string>>]> = [
  ['a missing state file', { [HEAD_PATH]: VALID[HEAD_PATH] }],
  ['a malformed state file', { ...VALID, [LINE_PATH]: 'broken' }],
  ['an old five-line state file', { ...VALID, [LINE_PATH]: '2000\nmain\npass\nDEV\n\n' }],
  ['an expired state file', { ...VALID, [LINE_PATH]: LINE.replace('2000', '1000') }],
  ['a state file of another branch', { ...VALID, [HEAD_PATH]: 'ref: refs/heads/other\n' }],
  ['no readable file at all', {}],
]

for (const [name, files] of HIDDEN) {
  test(`${SPEC} AC-6: ${name} draws nothing, and a good one is drawn after it`, async ($, on) => {
    const clock = mock.clock(on, { now: NOW })
    const disk = serve(on, files)
    await $.session.start(START)
    expect(await band($)).toBe(ENGINE_BAND)
    await clock.advance(5000)
    expect(await band($)).toBe(ENGINE_BAND)
    // A hook that threw on the bad file draws nothing too; only a working one shows the good file.
    disk.files = VALID
    await clock.advance(5000)
    expect(await band($)).toBe(stageText('2/5 slices', 4))
  })
}

// In a worktree `.git` is a file that names the git folder, so `.git/HEAD` cannot be read.
const worktree = (gitDir: string, headPath: string, branch: string) => ({
  [LINE_PATH]: LINE,
  '/p/.git': `gitdir: ${gitDir}\n`,
  [headPath]: `ref: refs/heads/${branch}\n`,
})

for (const [branch, expected] of [['main', stageText('2/5 slices', 4)], ['other', ENGINE_BAND]] as const) {
  test(`${SPEC} AC-6: a worktree on branch ${branch} reads the folder its .git file names`, async ($, on) => {
    mock.clock(on, { now: NOW })
    serve(on, worktree('/main/.git/worktrees/wt', '/main/.git/worktrees/wt/HEAD', branch))
    await $.session.start(START)
    expect(await band($)).toBe(expected)
  })
}

test(`${SPEC} AC-7: the Nexus status line hides the stage line, another one does not`, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const settings = (command: string) => JSON.stringify({ statusLine: { type: 'command', command } })
  const disk = serve(on, { ...VALID, [SETTINGS_PATH]: settings('sh line.sh\n# nexus-wrap:abc') })
  await $.session.start(START)
  expect(await band($)).toBe(ENGINE_BAND)
  disk.files = { ...VALID, [SETTINGS_PATH]: settings('echo mine') }
  await clock.advance(5000)
  expect(await band($)).toBe(stageText('2/5 slices', 4))
})

test(`${SPEC} AC-8: the words follow language.conversation of project.yaml`, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const yaml = (lang: string) => ({ [YAML_PATH]: `language:\n  conversation: ${lang}\n` })
  const disk = serve(on, yaml('ko'))
  await $.session.start(START)
  await row($, disk)
  await clock.advance(180_000)
  const mark = async () => (await row($, disk)).split(' · ')[4]
  expect(await mark()).toBe('⚠️ 3분째 변화 없음')
  const cases = [[{}, '⚠️ no change for 3m'], [yaml('ja'), '⚠️ 3分間変化なし'], [yaml('fr'), '⚠️ no change for 3m'], [yaml('en'), '⚠️ no change for 3m']] as const
  for (const [files, expected] of cases) {
    disk.files = files
    await clock.advance(5000)
    expect(await mark()).toBe(expected)
  }
})

test(`${SPEC} AC-8: a language change redraws an ended row`, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const disk = serve(on, {})
  await $.session.start(START)
  const ui = await $.ui.mount({ plugin: 'nexus', component: 'AgentRow', surface: 'terminal', requestId: 'a1', props: { ...AGENT, status: 'completed' } })
  disk.files = { [YAML_PATH]: 'language:\n  conversation: ko\n' }
  await clock.advance(5000)
  expect(plain(disk.row.body)).toBe(body('✅ 완료'))
  await ui.unmount()
})

// How many timers the mod starts. Without mock.clock, so that the test itself answers clock.every.
const timers = async ($: any, on: any) => {
  const started: number[] = []
  const disk = serve(on, {})
  on('clock.every', (_: any, e: any) => {
    started.push(e.ms)
    return { value: undefined }
  })
  await $.session.start(START)
  return { started, disk }
}

test(`${SPEC} AC-5: one option on starts one 5 second timer`, { options: { agent_rows: false } }, async ($, on) => {
  expect((await timers($, on)).started).toEqual([5000])
})

test(`${SPEC} AC-5: with both options off no timer starts and nothing is read`, { options: { agent_rows: false, stage_line: false } }, async ($, on) => {
  const { started, disk } = await timers($, on)
  expect(started).toEqual([])
  expect(disk.reads).toEqual([])
  expect(await band($)).toBe(ENGINE_BAND)
})

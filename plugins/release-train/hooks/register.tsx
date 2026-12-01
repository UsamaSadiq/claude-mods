import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Snapshot, TrainPr } from '../types'
import {
  ago,
  awaitingProd,
  changesBetween,
  inFlight,
  isTrainCommand,
  labelOf,
  landed,
  laneOf,
  parseTrain,
  searchQueries,
  TRAIN_QUERY,
} from './train'

const PANE = 'release-train'
const TITLE = 'Release Train'
const REFRESH_MS = 180_000
const AFTER_SHIP_MS = 8_000
const EMPTY: Snapshot = { fetchedAt: 0, prs: [] }

const snapshot = atom({ plugin: 'release-train', key: 'snapshot' } as const, EMPTY, { shape: 'snapshot-1' })

const fetchTrain = async ($: EngineInterface, nowMs: number) => {
  const { open, merged } = searchQueries(nowMs)
  const ran = await $.process.run(
    ['gh', 'api', 'graphql', '-f', `query=${TRAIN_QUERY}`, '-f', `open=${open}`, '-f', `merged=${merged}`],
    { timeoutMs: 30_000 },
  )
  if (ran.exitCode !== 0) throw new Error(ran.stderr.trim().split('\n')[0] || `gh exited ${ran.exitCode}`)
  return parseTrain(ran.stdout)
}

const announce = ($: EngineInterface, before: Snapshot, prs: TrainPr[]) => {
  if (before.fetchedAt === 0) return
  const changes = changesBetween(before.prs, prs)
  if (changes.length > 0) $.ui.toast(`Train: ${changes.slice(0, 3).join(' · ')}`)
}

const refresh = async ($: EngineInterface) => {
  const nowMs = await $.clock.now()
  const before = await read($, snapshot)
  try {
    const prs = await fetchTrain($, nowMs)
    announce($, before, prs)
    await update($, snapshot, () => ({ fetchedAt: nowMs, prs }))
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    await update($, snapshot, current => ({ ...current, error: message }))
  }
}

const openPane = ($: EngineInterface) => $.ui.open({ id: PANE, title: TITLE })

const openInBrowser = async ($: EngineInterface, url: string, surface: Parameters<EngineInterface['ui']['copy']>[0]['surface']) => {
  const opened = await $.process.run(['open', url]).catch(() => ({ exitCode: 1 }))
  if (opened.exitCode !== 0) await $.ui.copy({ text: url, surface })
}

const mergeWhenGreen = ($: EngineInterface, pr: TrainPr) =>
  $.prompt.submit({
    text: `Merge ${pr.url} once all its CI checks pass (wait for running checks, stop and tell me if one fails), then tell me which lane it landed in.`,
    consent: 'Pressed Merge when green in the Release Train pane',
  })

const REVIEW_MARK = { approved: '✓', changes: '✗', required: '…', none: '·' } as const
const CHECKS_MARK = { passing: '✓', failing: '✗', running: '◐', none: '·' } as const
const TONE = { '✓': 'success', '✗': 'error', '◐': 'warning', '…': 'warning', '·': 'inactive' } as const

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    await $.command.register({ name: 'train', description: 'Open the Release Train pane and refresh your PRs' })
    $.clock.every(REFRESH_MS, () => void refresh($))
    void refresh($)
    void openPane($)
    return started
  })

  on('command.run', { command: 'train' }, async $ => {
    await openPane($)
    await refresh($)
    const { prs } = await read($, snapshot)
    return { text: `Release Train: ${inFlight(prs).length} PRs in flight.` }
  })

  on('tool.call', async ($, e, next) => {
    const ran = await next(e)
    const command = (e as unknown as { command?: unknown }).command
    if (e.tool === 'Bash' && typeof command === 'string' && isTrainCommand(command)) {
      $.clock.after(AFTER_SHIP_MS, () => void refresh($))
    }
    return ran
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const [current, nowMs] = await Promise.all([read($, snapshot), $.clock.now()])
    const flying = inFlight(current.prs)
    const done = landed(current.prs, nowMs)
    const promotions = awaitingProd(current.prs)
    const failing = flying.filter(pr => pr.checks === 'failing').length
    const room = Math.max(3, Math.floor(((e.viewport?.rows ?? 40) - 12) / 3))

    const Mark = ({ label, mark }: { label: string; mark: keyof typeof TONE }) => (
      <Text>
        <Text dimColor>{label} </Text>
        <Text color={TONE[mark]}>{mark}</Text>{'  '}
      </Text>
    )

    const Row = ({ pr }: { pr: TrainPr }) => (
      <Box key={`row-${pr.repo}#${pr.number}`} flexDirection="column" marginBottom={1}>
        <Text wrap="truncate-end">
          <Text color="suggestion" bold>{labelOf(pr)}</Text> {pr.isDraft ? <Text dimColor>draft </Text> : null}{pr.title}
        </Text>
        <Box flexDirection="row" flexWrap="wrap">
          <Mark label="review" mark={REVIEW_MARK[pr.review]} />
          <Mark label="ci" mark={CHECKS_MARK[pr.checks]} />
          <Text dimColor>→ {pr.base}</Text>
          {laneOf(pr.base) !== 'main' && <Text color="merged"> [{laneOf(pr.base)}]</Text>}
        </Box>
        <Box flexDirection="row" gap={2}>
          {!pr.isDraft && (
            <Button key={`merge-${pr.repo}#${pr.number}`} dimColor onPress={() => mergeWhenGreen($, pr)}>
              Merge when green
            </Button>
          )}
          <Button key={`open-${pr.repo}#${pr.number}`} dimColor onPress={press => openInBrowser($, pr.url, press.surface)}>
            Open
          </Button>
        </Box>
      </Box>
    )

    return (
      <Box flexDirection="column">
        <Box flexDirection="row" justifyContent="space-between">
          <Text>
            <Text bold>{flying.length} in flight</Text>
            {failing > 0 && <Text color="error"> · {failing} failing</Text>}
            {promotions.length > 0 && <Text color="warning"> · {promotions.length} awaiting prod</Text>}
          </Text>
          <Button key="refresh" hotkey="r" plain label="refresh" onPress={() => refresh($)} />
        </Box>
        <Text dimColor>
          {current.fetchedAt === 0 ? 'loading from GitHub…' : `updated ${ago(current.fetchedAt, nowMs)}`}
        </Text>
        {current.error && <Text color="error" wrap="truncate-end">gh: {current.error}</Text>}

        <Box marginTop={1} flexDirection="column">
          <Text color="claude" bold>IN FLIGHT</Text>
          {flying.length === 0 && current.fetchedAt > 0 && <Text dimColor>No open PRs.</Text>}
          {flying.slice(0, room).map(pr => <Row pr={pr} />)}
          {flying.length > room && <Text dimColor>+{flying.length - room} more, widen or heighten the pane</Text>}
        </Box>

        {promotions.length > 0 && (
          <Box marginTop={1} flexDirection="column">
            <Text color="claude" bold>ON STAGING, NOT YET IN PROD</Text>
            {promotions.map(p => (
              <Text key={`promo-${p.repo}`} wrap="truncate-end">
                <Text color="warning">◐</Text> {p.repo.split('/')[1]} <Text dimColor>{p.waiting.map(pr => `#${pr.number}`).join(' ')}</Text>
              </Text>
            ))}
          </Box>
        )}

        {done.length > 0 && (
          <Box marginTop={1} flexDirection="column">
            <Text color="claude" bold>LANDED, LAST 48H</Text>
            {done.slice(0, 6).map(pr => (
              <Text key={`done-${pr.repo}#${pr.number}`} wrap="truncate-end">
                <Text color="success">✓</Text> {labelOf(pr)} <Text dimColor>→ {pr.base} · {ago(Date.parse(pr.mergedAt ?? ''), nowMs)}</Text>
              </Text>
            ))}
          </Box>
        )}
      </Box>
    )
  })
}

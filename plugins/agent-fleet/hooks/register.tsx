import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Fleet, FleetAgent, FleetStatus } from '../types'
import {
  contextShare,
  describeCall,
  elapsed,
  isLive,
  ordered,
  progressOf,
  recordCall,
  sameAgents,
  shortModel,
  summary,
  titleOf,
  toFleetAgent,
  tokens,
} from './fleet'

const PANE = 'agent-fleet'
const TITLE = 'Agents'
const POLL_MS = 2_000
const FINISHED_SHOWN = 6

const fleet = atom({ plugin: 'agent-fleet', key: 'fleet' } as const, { agents: [], activity: {} } as Fleet, { shape: 'fleet-1' })

const STATUS_MARK: Record<FleetStatus, { mark: string; tone: 'warning' | 'suggestion' | 'inactive' | 'success' | 'error' }> = {
  running: { mark: '◐', tone: 'warning' },
  waiting: { mark: '…', tone: 'suggestion' },
  pending: { mark: '○', tone: 'inactive' },
  idle: { mark: '○', tone: 'suggestion' },
  completed: { mark: '✓', tone: 'success' },
  failed: { mark: '✗', tone: 'error' },
  killed: { mark: '✗', tone: 'error' },
}

const poll = async ($: EngineInterface) => {
  const agents = (await $.agent.list()).map(agent => toFleetAgent(agent as Parameters<typeof toFleetAgent>[0]))
  const current = await read($, fleet)
  if (!sameAgents(current.agents, agents)) await update($, fleet, f => ({ ...f, agents }))
}

const openPane = ($: EngineInterface) => $.ui.open({ id: PANE, title: TITLE })

const sendTo = async ($: EngineInterface, agent: FleetAgent, text: string) => {
  const sent = await $.session.send({ to: { agentId: agent.id }, text })
  await update($, fleet, f => ({ ...f, composeFor: undefined, sentTo: agent.id }))
  return sent
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    await $.command.register({ name: 'fleet', description: 'Open the Agents pane: running and finished subagents with their progress' })
    $.clock.every(POLL_MS, () => void poll($).catch(() => undefined))
    return started
  })

  on('command.run', { command: 'fleet' }, async $ => {
    await poll($)
    await $.ui.open({ id: PANE, title: TITLE, focus: true })
    const { live } = summary((await read($, fleet)).agents)
    return { text: `Agents: ${live} running.` }
  })

  on('agent.spawn', async ($, e, next) => {
    const spawned = await next(e)
    void openPane($)
    void poll($)
    return spawned
  })

  on('agent.report', async ($, e, next) => {
    const reported = await next(e)
    const agent = (await read($, fleet)).agents.find(a => a.id === e.agentId)
    const name = agent ? titleOf(agent) : e.subagentType
    $.ui.toast(`Agent ${e.status === 'completed' ? 'finished' : e.status}: ${name}`)
    void poll($)
    return reported
  })

  on('tool.call', async ($, e, next) => {
    if (e.agentId) {
      const call = describeCall(e.tool, e as unknown as Record<string, unknown>)
      const at = await $.clock.now()
      await update($, fleet, f => ({ ...f, activity: recordCall(f.activity, e.agentId!, call, at) }))
    }
    return next(e)
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Input } = $.ui.resolve(e)
    const [state, nowMs] = await Promise.all([read($, fleet), $.clock.now()])
    const all = ordered(state.agents)
    const live = all.filter(isLive)
    const finished = all.filter(a => !isLive(a)).slice(0, FINISHED_SHOWN)
    const counts = summary(state.agents)

    const Row = ({ agent }: { agent: FleetAgent }) => {
      const { mark, tone } = STATUS_MARK[agent.status]
      const activity = state.activity[agent.id]
      const share = contextShare(agent)
      const progress = progressOf(agent)
      const isComposing = state.composeFor === agent.id
      return (
        <Box key={`agent-${agent.id}`} flexDirection="column" marginBottom={1}>
          <Text wrap="truncate-end">
            <Text color={tone}>{mark}</Text> <Text bold>{titleOf(agent)}</Text> <Text dimColor>{agent.type}</Text>
          </Text>
          <Text dimColor wrap="truncate-end">
            {'  '}
            {[
              shortModel(agent.model),
              elapsed(agent.startTime, nowMs),
              `${tokens(agent.tokenCount)} tok${share === undefined ? '' : ` (${share}%)`}`,
              activity ? `${activity.tools} tools` : undefined,
            ]
              .filter(Boolean)
              .join(' · ')}
          </Text>
          {progress && <Text wrap="truncate-end">{'  '}{progress}</Text>}
          {activity && isLive(agent) && (
            <Text color="subtle" wrap="truncate-end">
              {'  '}↳ {activity.lastCall}
            </Text>
          )}
          {state.sentTo === agent.id && <Text color="success">{'  '}message sent</Text>}
          {isComposing ? (
            <Input
              key={`msg-${agent.id}`}
              label={`Message ${titleOf(agent)}`}
              placeholder={isLive(agent) ? 'e.g. stop after this file' : 'resumes it from its transcript'}
              submitLabel="Send"
              autoFocus
              onSubmit={text => (text.trim() ? sendTo($, agent, text.trim()) : update($, fleet, f => ({ ...f, composeFor: undefined })))}
            />
          ) : (
            <Button key={`compose-${agent.id}`} dimColor onPress={() => update($, fleet, f => ({ ...f, composeFor: agent.id, sentTo: undefined }))}>
              {'  '}Message
            </Button>
          )}
        </Box>
      )
    }

    return (
      <Box flexDirection="column">
        <Text>
          <Text bold>{counts.live} running</Text>
          {counts.failed > 0 && <Text color="error"> · {counts.failed} failed</Text>}
          <Text dimColor> · {counts.done} done · {tokens(counts.total)} tokens</Text>
        </Text>
        <Box marginTop={1} flexDirection="column">
          <Text color="claude" bold>RUNNING</Text>
          {live.length === 0 && <Text dimColor>No agents running.</Text>}
          {live.map(agent => <Row agent={agent} />)}
        </Box>
        {finished.length > 0 && (
          <Box marginTop={1} flexDirection="column">
            <Text color="claude" bold>FINISHED</Text>
            {finished.map(agent => <Row agent={agent} />)}
          </Box>
        )}
      </Box>
    )
  })
}

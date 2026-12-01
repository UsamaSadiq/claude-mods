import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Decision, Draft, Entry, Outcome } from '../types'
import { draftOf, editedInput, isDecision, keepRecent, outcomeOf, refusalOf } from './drafts'

const HISTORY_PANE = 'outbox'
const CARD_PREFIX = 'outbox-'
const KEEP = 30

const entries = atom({ plugin: 'outbox', key: 'entries' } as const, [] as Entry[], { shape: 'entries-1' })

const approved = new Set<string>()

const cardIdOf = (toolUseId: string) => `${CARD_PREFIX}${toolUseId.replace(/[^A-Za-z0-9_-]/g, '').slice(-48)}`

const record = ($: EngineInterface, entry: Entry) =>
  update($, entries, all => keepRecent([entry, ...all.filter(e => e.id !== entry.id)], KEEP))

const settle = ($: EngineInterface, id: string, outcome: Outcome, note?: string) =>
  update($, entries, all => all.map(e => (e.id === id ? { ...e, outcome, note } : e)))

const headline = (draft: Draft) => `${draft.service} ${draft.action} → ${draft.target}`

const askInTerminal = async ($: EngineInterface, draft: Draft): Promise<Decision | undefined> => {
  const answer = await $.ui.ask(`${headline(draft)}\n\n${draft.body}`, ['Send', 'Discard', 'Hold'])
  if (answer === 'Send') return { action: 'send' }
  if (answer === 'Discard') return { action: 'discard' }
  return undefined
}

const askInPane = async ($: EngineInterface, cardId: string, draft: Draft): Promise<Decision | undefined | 'unplaced'> => {
  const title = `Outbox · ${draft.service}`
  const opened = await $.ui.open({ id: cardId, title, focus: true, closeOnEscape: true, rows: 18 })
  if (!opened.isPlaced) {
    await $.ui.close({ id: cardId })
    return 'unplaced'
  }
  const closed = await $.ui.open({ id: cardId, title, wait: true })
  return closed.isPlaced && isDecision(closed.value) ? closed.value : undefined
}

const decide = async ($: EngineInterface, cardId: string, draft: Draft) => {
  void $.ui.notify(`${headline(draft)} is waiting for your approval`, { title: 'Outbox' })
  const fromPane = await askInPane($, cardId, draft)
  return fromPane === 'unplaced' ? askInTerminal($, draft) : fromPane
}

const OUTCOME_TONE = {
  waiting: 'warning',
  sent: 'success',
  failed: 'error',
  discarded: 'inactive',
  revise: 'suggestion',
  closed: 'inactive',
  unplaced: 'inactive',
} as const

const OUTCOME_LABEL = {
  waiting: 'waiting',
  sent: 'sent',
  failed: 'failed',
  discarded: 'discarded',
  revise: 'sent back',
  closed: 'held',
  unplaced: 'held',
} as const

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    await $.command.register({ name: 'outbox', description: 'Show the messages the Outbox held, sent and discarded' })
    return started
  })

  on('command.run', { command: 'outbox' }, async $ => {
    await $.ui.open({ id: HISTORY_PANE, title: 'Outbox', focus: true, closeOnEscape: true })
    const waiting = (await read($, entries)).filter(e => e.outcome === 'waiting').length
    return { text: waiting > 0 ? `Outbox: ${waiting} waiting for you.` : 'Outbox opened.' }
  })

  on('tool.call', async ($, e, next) => {
    const input = e as unknown as Record<string, unknown>
    const draft = draftOf(e.tool, input)
    if (!draft) return next(e)

    const id = e.tool_use_id
    await record($, { ...draft, id, at: await $.clock.now(), outcome: 'waiting' })
    const decision = await decide($, cardIdOf(id), draft)
    const refusal = refusalOf(decision)
    if (refusal || !decision) {
      await settle($, id, outcomeOf(decision), decision?.action === 'revise' ? decision.note : undefined)
      return { deny: refusal ?? 'Held in the Outbox.' }
    }

    approved.add(id)
    try {
      const ran = await next(editedInput(input, draft, decision) as typeof e)
      await settle($, id, ran.deny !== undefined || ran.isError ? 'failed' : 'sent')
      return ran
    } catch (error) {
      await settle($, id, 'failed')
      throw error
    } finally {
      approved.delete(id)
    }
  })

  on('tool.check', ($, e, next) =>
    e.tool_use_id && approved.has(e.tool_use_id) ? { decision: 'allow', reason: 'Approved in the Outbox' } : next(e),
  )

  on('ui.render', { component: 'Pane' }, async ($, e, next) => {
    if (e.requestId !== HISTORY_PANE && !e.requestId.startsWith(CARD_PREFIX)) return next(e)
    const { Box, Text, Button, Input } = $.ui.resolve(e)
    const all = await read($, entries)

    if (e.requestId === HISTORY_PANE) {
      return (
        <Box flexDirection="column">
          {all.length === 0 && <Text dimColor>Nothing has gone through the Outbox yet.</Text>}
          {all.slice(0, 15).map(entry => (
            <Box key={`h-${entry.id}`} flexDirection="column" marginBottom={1}>
              <Text wrap="truncate-end">
                <Text color={OUTCOME_TONE[entry.outcome]}>{OUTCOME_LABEL[entry.outcome].padEnd(10)}</Text>
                <Text bold>{entry.service}</Text> <Text dimColor>{entry.action} → {entry.target}</Text>
              </Text>
              <Text dimColor wrap="truncate-end">{entry.body.split('\n')[0]}</Text>
              {entry.note && <Text color="suggestion" wrap="truncate-end">revise: {entry.note}</Text>}
              <Button key={`copy-${entry.id}`} dimColor onPress={press => $.ui.copy({ text: entry.body, surface: press.surface })}>
                Copy
              </Button>
            </Box>
          ))}
        </Box>
      )
    }

    const cardId = e.requestId
    const entry = all.find(one => cardIdOf(one.id) === cardId)
    if (!entry) return <Text dimColor>This draft is no longer waiting.</Text>
    const choose = (decision: Decision) => $.ui.close({ id: cardId, value: decision })

    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="column">
          <Text>
            <Text bold color="claude">{entry.service}</Text> <Text>{entry.action}</Text> <Text dimColor>→</Text> <Text bold>{entry.target}</Text>
          </Text>
          {entry.subject && <Text>Subject: {entry.subject}</Text>}
        </Box>
        {entry.bodyKey ? (
          <Input
            key={`body-${entry.id}`}
            label="Message (edit, then Send edited)"
            value={entry.body}
            rows={Math.min(12, Math.max(3, entry.body.split('\n').length + 1))}
            submitLabel="Send edited"
            onSubmit={body => choose({ action: 'send', body })}
          />
        ) : (
          <Box borderStyle="round" borderDimColor paddingX={1}>
            <Text>{entry.body}</Text>
          </Box>
        )}
        <Box flexDirection="row" gap={2}>
          <Button key="send" hotkey="s" variant="primary" autoFocus onPress={() => choose({ action: 'send' })}>Send</Button>
          <Button key="copy" hotkey="c" onPress={press => $.ui.copy({ text: entry.body, surface: press.surface })}>Copy</Button>
          <Button key="discard" hotkey="d" onPress={() => choose({ action: 'discard' })}>Discard</Button>
        </Box>
        <Input
          key={`revise-${entry.id}`}
          label="Or tell Claude what to change"
          placeholder="e.g. shorter, drop the second paragraph"
          submitLabel="Revise"
          onSubmit={note => (note.trim() ? choose({ action: 'revise', note: note.trim() }) : undefined)}
        />
        <Text dimColor>Esc holds the message without sending it.</Text>
      </Box>
    )
  })
}

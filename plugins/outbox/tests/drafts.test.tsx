import { describe, expect, test } from 'claude-code/testing'

import type { Entry, Outcome } from '../types'
import { draftOf, editedInput, keepRecent, outcomeOf, refusalOf } from '../hooks/drafts'

const entry = (id: string, outcome: Outcome): Entry => ({ id, outcome, at: 0, service: 'Slack', action: 'message', target: 'C1', body: id })

describe('history', () => {
  test('waiting messages are never dropped to make room', () => {
    const all = [entry('new', 'sent'), entry('a', 'sent'), entry('b', 'sent'), entry('held', 'waiting')]
    expect(keepRecent(all, 2).map(e => e.id)).toEqual(['new', 'held'])
    expect(keepRecent(all, 10).map(e => e.id)).toEqual(['new', 'a', 'b', 'held'])
  })
})

const SLACK = 'mcp__claude_ai_Slack__slack_send_message'
const GMAIL = 'mcp__claude_ai_Gmail__send_message'

describe('which calls are held', () => {
  test('a Slack message, with its channel and thread', () => {
    expect(draftOf(SLACK, { channel_id: 'C123', message: 'hi', thread_ts: '1.2' })).toMatchObject({
      service: 'Slack',
      target: 'C123 (thread)',
      body: 'hi',
      bodyKey: 'message',
    })
  })

  test('a scheduled Slack message names its time', () => {
    const draft = draftOf('mcp__claude_ai_Slack__slack_schedule_message', { channel_id: 'C1', message: 'x', post_at: 1796200000 })
    expect(draft?.action).toBe('scheduled message at 2026-12-02 08:26 UTC')
  })

  test('Gmail send, reply and forward', () => {
    expect(draftOf(GMAIL, { to: ['a@x.io', 'b@x.io'], subject: 'S', body: 'B' })).toMatchObject({ target: 'a@x.io, b@x.io', subject: 'S', bodyKey: 'body' })
    expect(draftOf('mcp__claude_ai_Gmail__reply', { messageId: 'm', body: 'ok', replyAll: true })).toMatchObject({ action: 'reply all', target: 'the sender' })
    expect(draftOf('mcp__claude_ai_Gmail__forward', { messageId: 'm', to: ['c@x.io'], forwardText: 'fyi' })).toMatchObject({ bodyKey: 'forwardText', body: 'fyi' })
    expect(draftOf(GMAIL, { draftId: 'd1' })?.bodyKey).toBeUndefined()
  })

  test('drafts and other servers pass through', () => {
    expect(draftOf('mcp__claude_ai_Slack__slack_send_message_draft', { channel_id: 'C', message: 'x' })).toBeUndefined()
    expect(draftOf('mcp__claude_ai_Gmail__create_draft', { to: ['a@x.io'] })).toBeUndefined()
    expect(draftOf('mcp__claude_ai_twenty__send_message', { body: 'x' })).toBeUndefined()
  })

  test('GitHub comments through gh', () => {
    expect(draftOf('Bash', { command: 'gh pr comment 88 --body "Ready for review"' })).toMatchObject({ service: 'GitHub', target: 'pr 88', body: 'Ready for review' })
    expect(draftOf('Bash', { command: "gh issue comment 12 -b 'thanks'" })?.body).toBe('thanks')
    expect(draftOf('Bash', { command: 'gh api repos/o/r/issues/5/comments -f body="hello there"' })).toMatchObject({ target: 'issue #5', body: 'hello there' })
    expect(draftOf('Bash', { command: 'gh pr review 9 --approve' })).toBeUndefined()
    expect(draftOf('Bash', { command: 'gh pr view 88 --comments' })).toBeUndefined()
    expect(draftOf('Bash', { command: 'gh api repos/o/r/issues/5/comments' })).toBeUndefined()
  })
})

describe('decisions', () => {
  const draft = { service: 'Slack', action: 'message', target: 'C1', body: 'old', bodyKey: 'message' } as const

  test('an edited body replaces the message field only when it changed', () => {
    expect(editedInput({ channel_id: 'C1', message: 'old' }, draft, { action: 'send', body: 'new' })).toEqual({ channel_id: 'C1', message: 'new' })
    expect(editedInput({ message: 'old' }, draft, { action: 'send' })).toEqual({ message: 'old' })
  })

  test('every outcome but send refuses the call with a reason', () => {
    expect(refusalOf({ action: 'send' })).toBeUndefined()
    expect(refusalOf({ action: 'discard' })).toContain('discarded')
    expect(refusalOf({ action: 'revise', note: 'shorter' })).toContain('"shorter"')
    expect(refusalOf(undefined)).toContain('closed')
    expect(outcomeOf({ action: 'revise', note: 'x' })).toBe('revise')
    expect(outcomeOf(undefined)).toBe('closed')
  })
})

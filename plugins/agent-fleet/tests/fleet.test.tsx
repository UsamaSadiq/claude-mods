import { describe, expect, test } from 'claude-code/testing'

import type { FleetAgent } from '../types'
import { contextShare, describeCall, elapsed, ordered, progressOf, recordCall, shortModel, summary, toFleetAgent, tokens } from '../hooks/fleet'

describe('reading the engine list', () => {
  test('an unknown status reads as running and a missing token count as 0', () => {
    const read = toFleetAgent({ id: 'x', description: 'd', type: 't', status: 'suspended', label: 'd', startTime: 0, kind: 'local_agent' })
    expect(read.status).toBe('running')
    expect(read.tokenCount).toBe(0)
    expect(contextShare({ ...read, contextWindowSize: 1000 })).toBe(0)
  })
})

const agent = (overrides: Partial<FleetAgent>): FleetAgent => ({
  id: 'a1',
  description: 'scan repos',
  type: 'Explore',
  status: 'running',
  label: 'scan repos',
  startTime: 0,
  tokenCount: 0,
  ...overrides,
})

describe('fleet', () => {
  test('running first, then waiting and idle, finished last, newest first within a group', () => {
    const order = ordered([
      agent({ id: 'done', status: 'completed', startTime: 5 }),
      agent({ id: 'old', status: 'running', startTime: 1 }),
      agent({ id: 'new', status: 'running', startTime: 9 }),
      agent({ id: 'wait', status: 'waiting' }),
      agent({ id: 'bad', status: 'failed' }),
    ]).map(a => a.id)
    expect(order).toEqual(['new', 'old', 'wait', 'bad', 'done'])
  })

  test('a call reads as the tool and its most telling argument', () => {
    expect(describeCall('Bash', { command: 'gh pr checks 88\nmore' })).toBe('Bash gh pr checks 88')
    expect(describeCall('Read', { file_path: '/repo/src/app.ts' })).toBe('Read app.ts')
    expect(describeCall('mcp__claude_ai_Slack__slack_read_thread', { channel_id: 'C1' })).toBe('slack_read_thread')
  })

  test('activity counts calls per agent without touching the others', () => {
    const once = recordCall({}, 'a1', 'Read x', 1)
    const twice = recordCall(once, 'a1', 'Bash ls', 2)
    expect(twice).toEqual({ a1: { tools: 2, lastCall: 'Bash ls', lastAt: 2 } })
    expect(once.a1?.tools).toBe(1)
  })

  test('figures read short', () => {
    expect(elapsed(0, 42_000)).toBe('42s')
    expect(elapsed(0, 185_000)).toBe('3m 5s')
    expect(elapsed(0, 3_900_000)).toBe('1h 5m')
    expect(tokens(182_400)).toBe('182k')
    expect(tokens(999_950)).toBe('1.0M')
    expect(tokens(1_250_000)).toBe('1.3M')
    expect(shortModel('claude-opus-5-5')).toBe('opus 5.5')
    expect(shortModel('claude-haiku-4-5-20251001')).toBe('haiku 4.5')
    expect(contextShare(agent({ tokenCount: 50_000, contextWindowSize: 200_000 }))).toBe(25)
  })

  test('progress shows only when it says more than the description', () => {
    expect(progressOf(agent({}))).toBeUndefined()
    expect(progressOf(agent({ label: 'Reading 4 of 9 repos\nextra' }))).toBe('Reading 4 of 9 repos')
  })

  test('summary counts live, failed, done and tokens', () => {
    expect(
      summary([agent({ tokenCount: 1000 }), agent({ status: 'killed' }), agent({ status: 'completed', tokenCount: 500 })]),
    ).toEqual({ live: 1, failed: 1, done: 1, total: 1500 })
  })
})

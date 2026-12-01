import { describe, expect, test } from 'claude-code/testing'

import type { TrainPr } from '../types'
import { awaitingProd, changesBetween, inFlight, isTrainCommand, landed, laneOf, parseTrain, ticketOf } from '../hooks/train'

const NOW = Date.parse('2026-12-01T12:00:00Z')

const pr = (overrides: Partial<TrainPr>): TrainPr => ({
  repo: 'acme/bundle',
  number: 1,
  title: 'feat: thing',
  url: 'https://github.com/acme/bundle/pull/1',
  branch: 'feature',
  base: 'main',
  isDraft: false,
  isMerged: false,
  review: 'none',
  checks: 'none',
  ...overrides,
})

const node = (number: number, extra: Record<string, unknown>) => ({
  number,
  title: `PR ${number}`,
  url: `https://github.com/acme/bundle/pull/${number}`,
  isDraft: false,
  headRefName: `user/proj-${number}-fix`,
  baseRefName: 'foss-sandbox',
  mergedAt: null,
  reviewDecision: null,
  repository: { nameWithOwner: 'acme/bundle' },
  commits: { nodes: [{ commit: { statusCheckRollup: { state: 'SUCCESS' } } }] },
  ...extra,
})

describe('parsing', () => {
  test('reads open and merged searches and skips non-PR nodes', () => {
    const json = JSON.stringify({
      data: {
        open: { nodes: [node(5, { reviewDecision: 'APPROVED' }), {}] },
        merged: { nodes: [node(4, { mergedAt: '2026-12-01T09:00:00Z', commits: { nodes: [] } })] },
      },
    })
    const [open, merged] = parseTrain(json)
    expect(open).toMatchObject({ number: 5, review: 'approved', checks: 'passing', ticket: 'PROJ-5', isMerged: false })
    expect(merged).toMatchObject({ number: 4, isMerged: true, checks: 'none' })
  })

  test('ticket comes from the branch first, then the title', () => {
    expect(ticketOf('dev/abc-865-admin', 'fix: x')).toBe('ABC-865')
    expect(ticketOf('feature', 'PROJ-12: x')).toBe('PROJ-12')
    expect(ticketOf('feature', 'docs: x')).toBeUndefined()
    expect(ticketOf('dev/changelog-v26-11-0-cut', 'docs: changelog')).toBeUndefined()
    expect(ticketOf('fix/utf-8-decode', 'fix: decode UTF-8 for ABC-12')).toBe('ABC-12')
    expect(ticketOf('feat/tls-1-3', 'feat: TLS-1 upgrade')).toBeUndefined()
  })

  test('a GraphQL error reply names the error', () => {
    expect(() => parseTrain(JSON.stringify({ data: null, errors: [{ message: 'Bad credentials' }] }))).toThrow('Bad credentials')
    expect(parseTrain(JSON.stringify({ data: { open: { nodes: [] } } }))).toEqual([])
  })
})

describe('lanes', () => {
  test('maps base branches to lanes', () => {
    expect(laneOf('foss-sandbox')).toBe('staging')
    expect(laneOf('foss-main')).toBe('prod')
    expect(laneOf('release/2026.12')).toBe('prod')
    expect(laneOf('main')).toBe('main')
  })

  test('flags staging merges newer than the last prod merge', () => {
    const prs = [
      pr({ number: 1, isMerged: true, base: 'foss-main', mergedAt: '2026-11-30T10:00:00Z' }),
      pr({ number: 2, isMerged: true, base: 'foss-sandbox', mergedAt: '2026-11-30T09:00:00Z' }),
      pr({ number: 3, isMerged: true, base: 'foss-sandbox', mergedAt: '2026-12-01T09:00:00Z' }),
      pr({ repo: 'acme/other', number: 9, isMerged: true, base: 'foss-sandbox', mergedAt: '2026-12-01T09:00:00Z' }),
    ]
    const promotions = awaitingProd(prs)
    expect(promotions.map(p => [p.repo, p.waiting.map(w => w.number)])).toEqual([['acme/bundle', [3]]])
  })
})

describe('ordering and windows', () => {
  test('failing first, ready next, drafts last', () => {
    const order = inFlight([
      pr({ number: 1, isDraft: true }),
      pr({ number: 2, checks: 'running' }),
      pr({ number: 3, checks: 'passing', review: 'approved' }),
      pr({ number: 4, checks: 'failing' }),
      pr({ number: 5, isMerged: true }),
    ]).map(p => p.number)
    expect(order).toEqual([4, 3, 2, 1])
  })

  test('landed keeps the last 48 hours, newest first', () => {
    const order = landed(
      [
        pr({ number: 1, isMerged: true, mergedAt: '2026-11-28T12:00:00Z' }),
        pr({ number: 2, isMerged: true, mergedAt: '2026-12-01T08:00:00Z' }),
        pr({ number: 3, isMerged: true, mergedAt: '2026-11-30T20:00:00Z' }),
      ],
      NOW,
    ).map(p => p.number)
    expect(order).toEqual([2, 3])
  })
})

describe('changes', () => {
  test('reports merges, CI flips and approvals only', () => {
    const before = [pr({ number: 1 }), pr({ number: 2, checks: 'running' }), pr({ number: 3 }), pr({ number: 4 })]
    const after = [
      pr({ number: 1, isMerged: true, base: 'foss-sandbox' }),
      pr({ number: 2, checks: 'failing' }),
      pr({ number: 3, review: 'approved' }),
      pr({ number: 4 }),
      pr({ number: 5 }),
    ]
    expect(changesBetween(before, after)).toEqual([
      'bundle #1 merged into foss-sandbox',
      'bundle #2 CI failing',
      'bundle #3 approved',
    ])
  })

  test('recognises commands that move the train', () => {
    expect(isTrainCommand('gh pr merge 88 --squash')).toBe(true)
    expect(isTrainCommand('git -C /repo push origin feat')).toBe(true)
    expect(isTrainCommand('gh pr view 88')).toBe(false)
  })
})

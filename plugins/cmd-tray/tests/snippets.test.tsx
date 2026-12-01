import { describe, expect, test } from 'claude-code/testing'

import type { Snippet } from '../types'
import { extractCommands, matches, merge, riskOf, toSnippet } from '../hooks/snippets'

const ANSWER = [
  'Check the cookie settings on prod:',
  '',
  '```bash',
  "$ ssh prod 'docker inspect oauth2-proxy | grep COOKIE'",
  '```',
  '',
  '**Run these yourself:**',
  '```',
  '/mcp disable askii-plane-mcp',
  '```',
  '',
  'Then tail the logs:',
  '```',
  'docker logs --tail 200 chatwoot',
  '```',
  '',
  'Or type `! gh pr checks 88` to watch CI.',
  '```ts',
  'const x = 1',
  '```',
].join('\n')

describe('finding commands in a reply', () => {
  test('takes shell blocks and inline ! commands, with the line before as the title', () => {
    expect(extractCommands(ANSWER)).toEqual([
      { command: "ssh prod 'docker inspect oauth2-proxy | grep COOKIE'", title: 'Check the cookie settings on prod' },
      { command: 'docker logs --tail 200 chatwoot', title: 'Then tail the logs' },
      { command: 'gh pr checks 88', title: 'Or type `! gh pr checks 88` to watch CI.'.replace(/`/g, '') },
    ])
  })

  test('the same command twice is kept once', () => {
    expect(extractCommands('```sh\nls -la\n```\n```sh\nls -la\n```')).toHaveLength(1)
  })
})

describe('risk', () => {
  test('reads stay read-only', () => {
    for (const command of ['docker logs --tail 50 app', 'gh pr view 88', 'git log --oneline -5', 'cat .env 2>/dev/null', 'ls >/dev/null', "ssh host 'docker ps'"]) {
      expect(riskOf(command)).toBe('reads')
    }
  })

  test('writes are flagged', () => {
    for (const command of [
      'rm -rf build',
      'echo X=1 >> .env',
      'git push origin main',
      'docker compose up -d',
      'gh pr merge 88 --squash',
      "ssh host 'sudo systemctl restart nginx'",
      'curl -X POST https://x.io',
      'psql -c "DELETE FROM users"',
    ]) {
      expect(riskOf(command)).toBe('changes')
    }
  })
})

describe('saving', () => {
  const snip = (command: string, at: number, isPinned = false): Snippet => ({ ...toSnippet({ command, title: '' }, 'p', at), isPinned })

  test('new commands go first, repeats move up and keep their pin', () => {
    const saved = [snip('a', 1, true), snip('b', 2)]
    const merged = merge(saved, [snip('b', 5), snip('c', 5)])
    expect(merged.map(s => [s.command, s.isPinned])).toEqual([
      ['a', true],
      ['b', false],
      ['c', false],
    ])
  })

  test('the limit drops the oldest unpinned ones only', () => {
    const saved = [snip('pinned', 0, true), snip('old', 1), snip('mid', 2)]
    expect(merge(saved, [snip('new', 9)], 3).map(s => s.command)).toEqual(['pinned', 'new', 'mid'])
  })

  test('the filter matches command, title and project', () => {
    const s = { ...snip('docker logs app', 1), title: 'Tail chatwoot', project: 'foss-moneta' }
    expect(matches(s, 'CHATWOOT')).toBe(true)
    expect(matches(s, 'moneta')).toBe(true)
    expect(matches(s, 'kubectl')).toBe(false)
    expect(matches(s, '')).toBe(true)
  })
})

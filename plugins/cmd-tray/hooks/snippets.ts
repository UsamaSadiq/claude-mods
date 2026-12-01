import type { Risk, Snippet } from '../types'

export const KEEP = 50

const SHELL_LANGS = new Set(['bash', 'sh', 'shell', 'zsh', 'console'])
const FENCE = /```([\w-]*)[^\n]*\n([\s\S]*?)```/g
const INLINE_BANG = /`!\s+([^`\n]+)`/g
const CLI_START =
  /^(!\s+)?(ssh|scp|gh|git|docker|kubectl|helm|jq|curl|ls|cat|tail|head|grep|rg|find|psql|redis-cli|valkey-cli|npm|pnpm|yarn|pip|uv|python3?|node|make|brew|systemctl|journalctl|openssl|dig|nslookup|kill|ps|df|du|tar|sed|awk|cd|export|claude)\b/

export type Found = { command: string; title: string }

const stripPrompt = (line: string) => line.replace(/^\s*(\$|!)\s+/, '')

const cleanCommand = (body: string) =>
  body
    .split('\n')
    .map(stripPrompt)
    .join('\n')
    .trim()

const looksLikeShell = (lang: string, body: string) => {
  if (SHELL_LANGS.has(lang.toLowerCase())) return true
  if (lang !== '') return false
  const lines = body.split('\n').filter(line => line.trim() !== '' && !line.trim().startsWith('#'))
  return lines.length > 0 && CLI_START.test(lines[0]!.trim())
}

const plainTitle = (line: string) =>
  line
    .replace(/[*_`#>]/g, '')
    .replace(/^\s*([-+]|\d+\.)\s+/, '')
    .replace(/:\s*$/, '')
    .trim()

const shortened = (title: string) => (title.length > 90 ? `${title.slice(0, 89)}…` : title)

const titleBefore = (text: string, index: number) => {
  const lines = text.slice(0, index).split('\n').reverse()
  const line = lines.find(l => l.trim() !== '' && !l.trim().startsWith('```')) ?? ''
  return shortened(plainTitle(line))
}

const lineAround = (text: string, index: number) => {
  const start = text.lastIndexOf('\n', index) + 1
  const end = text.indexOf('\n', index)
  return shortened(plainTitle(text.slice(start, end === -1 ? undefined : end)))
}

export const extractCommands = (answer: string): Found[] => {
  const blocks = [...answer.matchAll(FENCE)]
    .filter(match => looksLikeShell(match[1] ?? '', match[2] ?? ''))
    .map(match => ({ command: cleanCommand(match[2] ?? ''), title: titleBefore(answer, match.index ?? 0) }))
  const inline = [...answer.matchAll(INLINE_BANG)].map(match => ({
    command: (match[1] ?? '').trim(),
    title: lineAround(answer, match.index ?? 0),
  }))
  const seen = new Set<string>()
  return [...blocks, ...inline].filter(found => found.command !== '' && !seen.has(found.command) && seen.add(found.command))
}

const CHANGES = [
  /(^|[\s;&|])(rm|mv|rmdir|chmod|chown|kill|pkill|sudo|tee|truncate|dd|reboot|shutdown)\s/,
  /(^|[^>2&])>{1,2}\s*(?!\/dev\/null)[^&\s]/,
  /\bsed\s+-i\b/,
  /\bgit\s+(push|commit|reset|rebase|merge|checkout|cherry-pick|tag|stash|clean|rm|mv|branch\s+-[dD])\b/,
  /\bgh\s+(pr\s+(merge|create|close|comment|review|edit)|issue\s+(create|close|comment|edit)|release\s+create|workflow\s+run|api\s+.*-X\s*(POST|PUT|PATCH|DELETE))\b/,
  /\bdocker\s+(compose\s+)?(up|down|restart|stop|start|rm|rmi|run|exec|pull|build|kill|prune|system\s+prune)\b/,
  /\bkubectl\s+(apply|delete|rollout|scale|patch|edit|exec|create|replace)\b/,
  /\bsystemctl\s+(start|stop|restart|reload|enable|disable)\b/,
  /\b(npm|pnpm|yarn|pip|uv|brew)\s+(install|add|remove|uninstall|upgrade|update|publish)\b/,
  /\bcurl\b.*\s-X\s*(POST|PUT|PATCH|DELETE)\b/,
  /\bcurl\b.*\s(-d|--data\S*)\s/,
  /\b(UPDATE|DELETE\s+FROM|INSERT\s+INTO|DROP|ALTER|TRUNCATE)\b/,
  /\b(valkey|redis)-cli\b.*\b(DEL|SET|FLUSHALL|FLUSHDB|EXPIRE)\b/i,
]

export const riskOf = (command: string): Risk => (CHANGES.some(pattern => pattern.test(command)) ? 'changes' : 'reads')

const idOf = (command: string) => {
  let hash = 0
  for (const char of command) hash = (hash * 31 + char.charCodeAt(0)) | 0
  return `c${(hash >>> 0).toString(36)}`
}

export const toSnippet = (found: Found, project: string, at: number): Snippet => ({
  id: idOf(found.command),
  command: found.command,
  title: found.title,
  project,
  at,
  risk: riskOf(found.command),
  isPinned: false,
})

export const merge = (saved: readonly Snippet[], fresh: readonly Snippet[], limit = KEEP): Snippet[] => {
  const freshIds = new Set(fresh.map(s => s.id))
  const carried = fresh.map(s => ({ ...s, isPinned: saved.find(old => old.id === s.id)?.isPinned ?? false }))
  const all = [...carried, ...saved.filter(s => !freshIds.has(s.id))]
  const pinned = all.filter(s => s.isPinned)
  const rest = ordered(all.filter(s => !s.isPinned)).slice(0, Math.max(0, limit - pinned.length))
  return ordered([...pinned, ...rest])
}

export const ordered = (snippets: readonly Snippet[]) =>
  [...snippets].sort((a, b) => Number(b.isPinned) - Number(a.isPinned) || b.at - a.at)

export const matches = (snippet: Snippet, filter: string) => {
  const needle = filter.trim().toLowerCase()
  return needle === '' || `${snippet.command}\n${snippet.title}\n${snippet.project}`.toLowerCase().includes(needle)
}

export const isSnippetList = (value: unknown): value is Snippet[] =>
  Array.isArray(value) && value.every(item => typeof item === 'object' && item !== null && typeof (item as Snippet).command === 'string')

import type { Decision, Draft, Entry, Outcome } from '../types'

export const keepRecent = (entries: readonly Entry[], limit: number): Entry[] => {
  const waiting = entries.filter(e => e.outcome === 'waiting')
  const room = Math.max(0, limit - waiting.length)
  const settled = entries.filter(e => e.outcome !== 'waiting').slice(0, room)
  const kept = new Set([...waiting, ...settled])
  return entries.filter(e => kept.has(e))
}

type Input = Record<string, unknown>

const text = (value: unknown) => (typeof value === 'string' ? value : undefined)
const list = (value: unknown) => (Array.isArray(value) ? value.filter(v => typeof v === 'string').join(', ') : text(value))

const slackTarget = (input: Input) => {
  const channel = text(input.channel_id) ?? 'unknown channel'
  return input.thread_ts ? `${channel} (thread)` : channel
}

const scheduledFor = (postAt: unknown) =>
  typeof postAt === 'number' ? ` at ${new Date(postAt * 1000).toISOString().slice(0, 16).replace('T', ' ')} UTC` : ''

const gmailBody = (input: Input, key: string): Pick<Draft, 'body' | 'bodyKey'> => {
  if (text(input.draftId)) return { body: `Sends the saved Gmail draft ${input.draftId} as it is.` }
  const plain = text(input[key])
  if (plain !== undefined) return { body: plain, bodyKey: key }
  return { body: text(input.htmlBody) ?? '' }
}

type McpRule = { server: RegExp; suffix: string; toDraft: (input: Input) => Draft }

const SLACK = /slack/i
const GMAIL = /gmail/i

const MCP_RULES: McpRule[] = [
  {
    server: SLACK,
    suffix: '__slack_send_message',
    toDraft: input => ({ service: 'Slack', action: 'message', target: slackTarget(input), body: text(input.message) ?? '', bodyKey: 'message' }),
  },
  {
    server: SLACK,
    suffix: '__slack_schedule_message',
    toDraft: input => ({
      service: 'Slack',
      action: `scheduled message${scheduledFor(input.post_at)}`,
      target: slackTarget(input),
      body: text(input.message) ?? '',
      bodyKey: 'message',
    }),
  },
  {
    server: GMAIL,
    suffix: '__send_message',
    toDraft: input => ({ service: 'Gmail', action: 'email', target: list(input.to) ?? 'draft recipients', subject: text(input.subject), ...gmailBody(input, 'body') }),
  },
  {
    server: GMAIL,
    suffix: '__reply',
    toDraft: input => ({ service: 'Gmail', action: input.replyAll ? 'reply all' : 'reply', target: list(input.to) ?? 'the sender', ...gmailBody(input, 'body') }),
  },
  {
    server: GMAIL,
    suffix: '__forward',
    toDraft: input => ({ service: 'Gmail', action: 'forward', target: list(input.to) ?? 'unknown', ...gmailBody(input, 'forwardText') }),
  },
]

const serverOf = (tool: string) => tool.slice(0, tool.lastIndexOf('__'))

const mcpDraft = (tool: string, input: Input) =>
  MCP_RULES.find(rule => tool.endsWith(rule.suffix) && rule.server.test(serverOf(tool)))?.toDraft(input)

const GH_COMMENT = /\bgh\s+(pr|issue)\s+(comment|review)\s+(\S+)/
const GH_API_COMMENT = /\bgh\s+api\b[^|;&]*\/(issues|pulls)\/(\d+)\/(comments|reviews)\b/
const BODY_FLAG = /(?:--body|-b)(?:=|\s+)("([^"\\]*(?:\\.[^"\\]*)*)"|'([^']*)')/
const FIELD_BODY = /-[fF]\s+body=("([^"\\]*(?:\\.[^"\\]*)*)"|'([^']*)'|(\S+))/

const quotedBody = (command: string) => {
  const flag = BODY_FLAG.exec(command) ?? FIELD_BODY.exec(command)
  return flag ? (flag[2] ?? flag[3] ?? flag[4] ?? '').replace(/\\"/g, '"') : undefined
}

const isReviewWithoutBody = (command: string) => /\bgh\s+pr\s+review\b/.test(command) && quotedBody(command) === undefined

const bashDraft = (command: string): Draft | undefined => {
  if (isReviewWithoutBody(command)) return undefined
  const cli = GH_COMMENT.exec(command)
  if (cli) {
    const [, kind, verb, ref] = cli
    return { service: 'GitHub', action: `${kind} ${verb}`, target: `${kind} ${ref}`, body: quotedBody(command) ?? command }
  }
  const api = GH_API_COMMENT.exec(command)
  if (api && /-X\s+POST|-[fF]\s+body=/.test(command)) {
    const [, kind, number] = api
    return { service: 'GitHub', action: 'comment', target: `${kind === 'pulls' ? 'pr' : 'issue'} #${number}`, body: quotedBody(command) ?? command }
  }
  return undefined
}

export const draftOf = (tool: string, input: Input): Draft | undefined =>
  tool === 'Bash' ? bashDraft(text(input.command) ?? '') : mcpDraft(tool, input)

export const editedInput = (input: Input, draft: Draft, decision: Decision): Input =>
  decision.action === 'send' && decision.body !== undefined && draft.bodyKey && decision.body !== draft.body
    ? { ...input, [draft.bodyKey]: decision.body }
    : input

export const outcomeOf = (decision: Decision | undefined): Outcome => {
  if (!decision) return 'closed'
  if (decision.action === 'discard') return 'discarded'
  if (decision.action === 'revise') return 'revise'
  return 'sent'
}

export const refusalOf = (decision: Decision | undefined) => {
  if (!decision) return 'The user closed the Outbox card without sending this message. Do not retry it unless they ask.'
  if (decision.action === 'discard') return 'The user discarded this message in the Outbox. Do not send it.'
  if (decision.action === 'revise') return `The user wants this message revised before it is sent: "${decision.note}". Redraft it and call the tool again.`
  return undefined
}

export const isDecision = (value: unknown): value is Decision =>
  typeof value === 'object' && value !== null && ['send', 'discard', 'revise'].includes((value as { action?: string }).action ?? '')

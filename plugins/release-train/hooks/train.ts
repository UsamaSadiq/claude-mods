import type { Checks, Review, TrainPr } from '../types'

export const MERGED_WINDOW_DAYS = 14
export const LANDED_WINDOW_HOURS = 48

const STAGING_BRANCHES = new Set(['foss-sandbox', 'sandbox', 'staging', 'stage', 'develop', 'dev'])
const PROD_BRANCHES = new Set(['foss-main', 'production', 'prod', 'release', 'live'])
const TICKET = /\b([A-Z]{2,}[A-Z0-9]*-\d+)\b/gi
const NOT_TICKETS = new Set(['UTF', 'TLS', 'SSL', 'SHA', 'ISO', 'RFC', 'HTTP', 'MD', 'IPV', 'ES', 'PY', 'NODE', 'PG', 'GPT'])

const PR_FIELDS = `... on PullRequest {
  number title url isDraft headRefName baseRefName mergedAt reviewDecision
  repository { nameWithOwner }
  commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }
}`

export const TRAIN_QUERY = `query($open: String!, $merged: String!) {
  open: search(query: $open, type: ISSUE, first: 50) { nodes { ${PR_FIELDS} } }
  merged: search(query: $merged, type: ISSUE, first: 50) { nodes { ${PR_FIELDS} } }
}`

const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10)

export const searchQueries = (nowMs: number) => ({
  open: 'is:pr author:@me is:open archived:false sort:updated-desc',
  merged: `is:pr author:@me is:merged merged:>=${isoDay(nowMs - MERGED_WINDOW_DAYS * 86_400_000)} sort:updated-desc`,
})

export type Lane = 'staging' | 'prod' | 'main'

export const laneOf = (base: string): Lane => {
  if (STAGING_BRANCHES.has(base) || base.startsWith('staging/')) return 'staging'
  if (PROD_BRANCHES.has(base) || base.startsWith('release/')) return 'prod'
  return 'main'
}

const toChecks = (state: string | undefined): Checks => {
  if (state === 'SUCCESS') return 'passing'
  if (state === 'FAILURE' || state === 'ERROR') return 'failing'
  if (state === 'PENDING' || state === 'EXPECTED') return 'running'
  return 'none'
}

const toReview = (decision: string | null | undefined): Review => {
  if (decision === 'APPROVED') return 'approved'
  if (decision === 'CHANGES_REQUESTED') return 'changes'
  if (decision === 'REVIEW_REQUIRED') return 'required'
  return 'none'
}

const ticketIn = (text: string) =>
  [...text.matchAll(TICKET)].map(match => match[1]!.toUpperCase()).find(key => !NOT_TICKETS.has(key.split('-')[0]!))

export const ticketOf = (branch: string, title: string) => ticketIn(branch) ?? ticketIn(title)

type RawPr = {
  number?: number
  title: string
  url: string
  isDraft: boolean
  headRefName: string
  baseRefName: string
  mergedAt: string | null
  reviewDecision: string | null
  repository: { nameWithOwner: string }
  commits: { nodes: { commit: { statusCheckRollup: { state: string } | null } }[] }
}

const toPr = (raw: RawPr): TrainPr => ({
  repo: raw.repository.nameWithOwner,
  number: raw.number ?? 0,
  title: raw.title,
  url: raw.url,
  branch: raw.headRefName,
  base: raw.baseRefName,
  ticket: ticketOf(raw.headRefName, raw.title),
  isDraft: raw.isDraft,
  isMerged: raw.mergedAt !== null,
  review: toReview(raw.reviewDecision),
  checks: toChecks(raw.commits.nodes[0]?.commit.statusCheckRollup?.state),
  mergedAt: raw.mergedAt ?? undefined,
})

const isPr = (node: Partial<RawPr>): node is RawPr => typeof node.number === 'number' && node.repository !== undefined

type Searches = { open?: { nodes: Partial<RawPr>[] }; merged?: { nodes: Partial<RawPr>[] } }
type GraphqlReply = { data?: Searches | null; errors?: { message: string }[] }

export const parseTrain = (json: string): TrainPr[] => {
  const reply = JSON.parse(json) as GraphqlReply
  if (!reply.data) throw new Error(reply.errors?.map(e => e.message).join('; ') || 'GitHub returned no data')
  const nodes = [...(reply.data.open?.nodes ?? []), ...(reply.data.merged?.nodes ?? [])]
  return nodes.filter(isPr).map(toPr)
}

const rankOpen = (pr: TrainPr) => {
  if (pr.isDraft) return 4
  if (pr.checks === 'failing' || pr.review === 'changes') return 0
  if (pr.checks === 'passing' && pr.review === 'approved') return 1
  if (pr.checks === 'running') return 2
  return 3
}

export const inFlight = (prs: readonly TrainPr[]) =>
  prs.filter(pr => !pr.isMerged).sort((a, b) => rankOpen(a) - rankOpen(b))

export const landed = (prs: readonly TrainPr[], nowMs: number) =>
  prs
    .filter(pr => pr.isMerged && nowMs - Date.parse(pr.mergedAt ?? '') <= LANDED_WINDOW_HOURS * 3_600_000)
    .sort((a, b) => Date.parse(b.mergedAt ?? '') - Date.parse(a.mergedAt ?? ''))

export type Promotion = { repo: string; waiting: TrainPr[] }

const latestMerge = (prs: readonly TrainPr[]) => Math.max(0, ...prs.map(pr => Date.parse(pr.mergedAt ?? '')))

export const awaitingProd = (prs: readonly TrainPr[]): Promotion[] => {
  const merged = prs.filter(pr => pr.isMerged)
  const repos = [...new Set(merged.map(pr => pr.repo))]
  return repos.flatMap(repo => {
    const inRepo = merged.filter(pr => pr.repo === repo)
    const prodMerges = inRepo.filter(pr => laneOf(pr.base) === 'prod')
    if (prodMerges.length === 0) return []
    const promotedAt = latestMerge(prodMerges)
    const waiting = inRepo.filter(pr => laneOf(pr.base) === 'staging' && Date.parse(pr.mergedAt ?? '') > promotedAt)
    return waiting.length > 0 ? [{ repo, waiting }] : []
  })
}

const keyOf = (pr: TrainPr) => `${pr.repo}#${pr.number}`

export const labelOf = (pr: TrainPr) => `${pr.ticket ?? pr.repo.split('/')[1]} #${pr.number}`

export const changesBetween = (before: readonly TrainPr[], after: readonly TrainPr[]): string[] => {
  const previous = new Map(before.map(pr => [keyOf(pr), pr]))
  return after.flatMap(pr => {
    const old = previous.get(keyOf(pr))
    if (!old) return []
    if (!old.isMerged && pr.isMerged) return [`${labelOf(pr)} merged into ${pr.base}`]
    if (old.checks !== pr.checks && pr.checks === 'failing') return [`${labelOf(pr)} CI failing`]
    if (old.checks !== pr.checks && pr.checks === 'passing') return [`${labelOf(pr)} CI green`]
    if (old.review !== pr.review && pr.review === 'approved') return [`${labelOf(pr)} approved`]
    if (old.review !== pr.review && pr.review === 'changes') return [`${labelOf(pr)} changes requested`]
    return []
  })
}

export const ago = (fromMs: number, nowMs: number) => {
  const minutes = Math.floor((nowMs - fromMs) / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  return hours < 24 ? `${hours}h ago` : `${Math.floor(hours / 24)}d ago`
}

export const isTrainCommand = (command: string) => /\bgh\s+pr\s+(merge|create|ready|close|reopen)\b|\bgit\s+(-C\s+\S+\s+)?push\b/.test(command)

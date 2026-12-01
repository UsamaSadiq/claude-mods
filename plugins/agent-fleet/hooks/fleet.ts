import type { Activity, FleetAgent, FleetStatus } from '../types'

export const LIVE: ReadonlySet<FleetStatus> = new Set(['pending', 'running', 'waiting', 'idle'])

export const isLive = (agent: FleetAgent) => LIVE.has(agent.status)

type AgentLike = Omit<FleetAgent, 'status' | 'tokenCount'> & { status: string; tokenCount?: number } & Record<string, unknown>

const KNOWN: ReadonlySet<string> = new Set<FleetStatus>(['pending', 'running', 'waiting', 'idle', 'completed', 'failed', 'killed'])

const statusOf = (status: string): FleetStatus => (KNOWN.has(status) ? (status as FleetStatus) : 'running')

export const toFleetAgent = ({ id, name, description, type, status, label, startTime, model, tokenCount, contextWindowSize, parentId }: AgentLike): FleetAgent => ({
  id,
  name,
  description,
  type,
  status: statusOf(status),
  label: label ?? description,
  startTime,
  model,
  tokenCount: Number.isFinite(tokenCount) ? tokenCount! : 0,
  contextWindowSize,
  parentId,
})

export const sameAgents = (a: readonly FleetAgent[], b: readonly FleetAgent[]) => JSON.stringify(a) === JSON.stringify(b)

const STATUS_ORDER: Record<FleetStatus, number> = { running: 0, waiting: 1, pending: 2, idle: 3, failed: 4, killed: 5, completed: 6 }

export const ordered = (agents: readonly FleetAgent[]) =>
  [...agents].sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || b.startTime - a.startTime)

const base = (path: string) => path.split('/').filter(Boolean).pop() ?? path

const firstLine = (text: string, max: number) => {
  const line = text.split('\n')[0]?.trim() ?? ''
  return line.length > max ? `${line.slice(0, max - 1)}…` : line
}

export const describeCall = (tool: string, input: Record<string, unknown>) => {
  const str = (key: string) => (typeof input[key] === 'string' ? (input[key] as string) : undefined)
  const detail =
    str('command') ?? (str('file_path') && base(str('file_path')!)) ?? str('pattern') ?? str('url') ?? str('query') ?? str('description') ?? ''
  const shortTool = tool.startsWith('mcp__') ? tool.split('__').slice(-1)[0]! : tool
  return detail ? `${shortTool} ${firstLine(detail, 48)}` : shortTool
}

export const recordCall = (activity: Record<string, Activity>, agentId: string, call: string, at: number): Record<string, Activity> => {
  const previous = activity[agentId]
  return { ...activity, [agentId]: { tools: (previous?.tools ?? 0) + 1, lastCall: call, lastAt: at } }
}

export const elapsed = (fromMs: number, nowMs: number) => {
  const seconds = Math.max(0, Math.floor((nowMs - fromMs) / 1000))
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  return minutes < 60 ? `${minutes}m ${seconds % 60}s` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`
}

export const tokens = (count: number) => {
  if (count >= 999_500) return `${(count / 1_000_000).toFixed(1)}M`
  return count >= 1000 ? `${Math.round(count / 1000)}k` : `${count}`
}

export const contextShare = (agent: FleetAgent) =>
  agent.contextWindowSize ? Math.round((agent.tokenCount / agent.contextWindowSize) * 100) : undefined

export const shortModel = (model?: string) => model?.replace(/^claude-/, '').replace(/-\d{8}$/, '').replace(/-(\d+)-(\d+)$/, ' $1.$2').replace(/-(\d+)$/, ' $1')

export const titleOf = (agent: FleetAgent) => agent.name ?? agent.description

export const progressOf = (agent: FleetAgent) => (agent.label && agent.label !== agent.description ? firstLine(agent.label, 120) : undefined)

export const summary = (agents: readonly FleetAgent[]) => {
  const live = agents.filter(isLive).length
  const failed = agents.filter(a => a.status === 'failed' || a.status === 'killed').length
  const done = agents.filter(a => a.status === 'completed').length
  const total = agents.reduce((sum, a) => sum + a.tokenCount, 0)
  return { live, failed, done, total }
}

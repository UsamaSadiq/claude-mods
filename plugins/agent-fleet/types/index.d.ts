export type FleetStatus = 'pending' | 'running' | 'waiting' | 'idle' | 'completed' | 'failed' | 'killed'

export type FleetAgent = {
  id: string
  name?: string
  description: string
  type: string
  status: FleetStatus
  label: string
  startTime: number
  model?: string
  tokenCount: number
  contextWindowSize?: number
  parentId?: string
}

export type Activity = { tools: number; lastCall: string; lastAt: number }

export type Fleet = { agents: FleetAgent[]; activity: Record<string, Activity>; composeFor?: string; sentTo?: string }

declare module 'claude-code' {
  interface PluginState {
    'agent-fleet': { fleet: Shaped<Fleet> }
  }
}

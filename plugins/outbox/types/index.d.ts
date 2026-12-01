export type Service = 'Slack' | 'Gmail' | 'GitHub'

export type Draft = {
  service: Service
  action: string
  target: string
  subject?: string
  body: string
  bodyKey?: string
}

export type Outcome = 'waiting' | 'sent' | 'failed' | 'discarded' | 'revise' | 'closed' | 'unplaced'

export type Entry = Draft & { id: string; at: number; outcome: Outcome; note?: string }

export type Decision =
  | { action: 'send'; body?: string }
  | { action: 'discard' }
  | { action: 'revise'; note: string }

declare module 'claude-code' {
  interface PluginState {
    outbox: { entries: Shaped<Entry[]> }
  }
}

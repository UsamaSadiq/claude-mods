export type Checks = 'passing' | 'failing' | 'running' | 'none'
export type Review = 'approved' | 'changes' | 'required' | 'none'

export type TrainPr = {
  repo: string
  number: number
  title: string
  url: string
  branch: string
  base: string
  ticket?: string
  isDraft: boolean
  isMerged: boolean
  review: Review
  checks: Checks
  mergedAt?: string
}

export type Snapshot = { fetchedAt: number; error?: string; prs: TrainPr[] }

declare module 'claude-code' {
  interface PluginState {
    'release-train': { snapshot: Shaped<Snapshot> }
  }
}

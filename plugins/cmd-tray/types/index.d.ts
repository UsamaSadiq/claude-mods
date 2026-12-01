export type Risk = 'reads' | 'changes'

export type Snippet = {
  id: string
  command: string
  title: string
  project: string
  at: number
  risk: Risk
  isPinned: boolean
}

declare module 'claude-code' {
  interface PluginState {
    'cmd-tray': { snippets: Shaped<Snippet[]>; filter: string }
  }
}

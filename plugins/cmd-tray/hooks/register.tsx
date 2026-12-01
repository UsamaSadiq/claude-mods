import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Snippet } from '../types'
import { extractCommands, isSnippetList, matches, merge, ordered, toSnippet } from './snippets'

const PANE = 'cmd-tray'
const STORE_KEY = 'snippets'
const SHOWN = 12
const PREVIEW_LINES = 4

const snippets = atom({ plugin: 'cmd-tray', key: 'snippets' } as const, [] as Snippet[], { shape: 'snippets-1' })
const filter = atom({ plugin: 'cmd-tray', key: 'filter' } as const, '')

const persist = async ($: EngineInterface, next: Snippet[]) => {
  await update($, snippets, () => next)
  await $.store.set(STORE_KEY, next)
}

const change = async ($: EngineInterface, fn: (all: Snippet[]) => Snippet[]) => persist($, fn(await read($, snippets)))

const projectName = async ($: EngineInterface) => {
  const cwd = await $.session.cwd()
  return cwd.split('/').filter(Boolean).pop() ?? cwd
}

const ago = (at: number, now: number) => {
  const minutes = Math.floor((now - at) / 60_000)
  if (minutes < 60) return `${Math.max(minutes, 0)}m`
  const hours = Math.floor(minutes / 60)
  return hours < 24 ? `${hours}h` : `${Math.floor(hours / 24)}d`
}

const preview = (command: string) => {
  const lines = command.split('\n')
  return lines.length > PREVIEW_LINES ? [...lines.slice(0, PREVIEW_LINES), `… ${lines.length - PREVIEW_LINES} more lines`] : lines
}

const openPane = ($: EngineInterface) => $.ui.open({ id: PANE, title: 'Commands', focus: true, closeOnEscape: true })

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    const stored = await $.store.get(STORE_KEY)
    if (isSnippetList(stored)) await update($, snippets, () => ordered(stored))
    await $.command.register({ name: 'cmd', description: 'Open the commands Claude handed you, ready to copy or run with ! (/cmd <filter>)' })
    return started
  })

  on('command.run', { command: 'cmd' }, async ($, e) => {
    await update($, filter, () => e.args.trim())
    await openPane($)
    const all = await read($, snippets)
    const shown = all.filter(s => matches(s, e.args)).length
    return { text: e.args.trim() ? `Commands: ${shown} matching "${e.args.trim()}".` : `Commands: ${all.length} saved.` }
  })

  on('turn.complete', async ($, e, next) => {
    const done = await next(e)
    if (e.agentId !== undefined || e.reason !== 'answer') return done
    const found = extractCommands(e.answer)
    if (found.length === 0) return done
    const [project, at] = await Promise.all([projectName($), $.clock.now()])
    await change($, all => merge(all, found.map(f => toSnippet(f, project, at))))
    $.ui.toast(`Saved ${found.length} command${found.length === 1 ? '' : 's'} · /cmd`)
    return done
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Input } = $.ui.resolve(e)
    const [all, needle, now] = await Promise.all([read($, snippets), read($, filter), $.clock.now()])
    const shown = all.filter(s => matches(s, needle))

    const Card = ({ snippet }: { snippet: Snippet }) => (
      <Box key={`card-${snippet.id}`} flexDirection="column" marginBottom={1}>
        <Text wrap="truncate-end">
          {snippet.isPinned && <Text color="warning">★ </Text>}
          <Text bold>{snippet.title || 'Command'}</Text>
        </Text>
        <Text dimColor>
          {snippet.project} · {ago(snippet.at, now)} ·{' '}
          {snippet.risk === 'changes' ? <Text color="warning">changes state</Text> : <Text color="success">read-only</Text>}
        </Text>
        <Box borderStyle="round" borderDimColor paddingX={1} flexDirection="column">
          {preview(snippet.command).map((line, index) => (
            <Text key={`l-${snippet.id}-${index}`} color="suggestion" wrap="truncate-end">
              {line}
            </Text>
          ))}
        </Box>
        <Box flexDirection="row" gap={2}>
          <Button key={`run-${snippet.id}`} dimColor onPress={() => $.prompt.fill({ text: `! ${snippet.command}` })}>
            Put in prompt
          </Button>
          <Button key={`copy-${snippet.id}`} dimColor onPress={press => $.ui.copy({ text: snippet.command, surface: press.surface })}>
            Copy
          </Button>
          <Button
            key={`pin-${snippet.id}`}
            dimColor
            onPress={() => change($, list => ordered(list.map(s => (s.id === snippet.id ? { ...s, isPinned: !s.isPinned } : s))))}
          >
            {snippet.isPinned ? 'Unpin' : 'Pin'}
          </Button>
          <Button key={`del-${snippet.id}`} dimColor onPress={() => change($, list => list.filter(s => s.id !== snippet.id))}>
            Delete
          </Button>
        </Box>
      </Box>
    )

    return (
      <Box flexDirection="column">
        <Input
          key="filter"
          label="Filter"
          placeholder="ssh, docker, a project name…"
          value={needle}
          submitLabel="Filter"
          onSubmit={text => update($, filter, () => text.trim())}
        />
        <Text dimColor>
          {shown.length} of {all.length} saved{needle ? ` · matching "${needle}"` : ''} · newest first, pinned on top
        </Text>
        <Box marginTop={1} flexDirection="column">
          {all.length === 0 && <Text dimColor>Shell commands from Claude's replies land here as they appear.</Text>}
          {shown.slice(0, SHOWN).map(snippet => (
            <Card snippet={snippet} />
          ))}
          {shown.length > SHOWN && <Text dimColor>+{shown.length - SHOWN} more, filter to narrow</Text>}
        </Box>
      </Box>
    )
  })
}

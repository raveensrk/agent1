// paint-pane: paints each assistant reply block in place with agent1-paint
// (bat, Pandoc syntax), since Claude Code ignores MessageDisplay output.
// /paint-pane also opens a pane with the last reply painted.
import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Line, Run } from '../types'

const PANE = 'paint-pane'
const lines = atom({ plugin: 'paint-pane', key: 'lines' } as const, [], { shape: 'lines-1' })

// parse turns bat's SGR codes into styled runs, one array per line. The
// painter escapes markers for Claude Code's Markdown pass; a pane has none,
// so the backslashes go.
function parse(text: string): Line[] {
  const out: Line[] = []
  for (const raw of text.split('\n')) {
    const line: Run[] = []
    let style: Omit<Run, 't'> = {}
    let last = 0
    const re = /\x1b\[([0-9;]*)m/g
    let m: RegExpExecArray | null
    const push = (t: string) => {
      t = t.replace(/\\([\\`*_{}\[\]()#+\-.!|~^=:<>@$"'])/g, '$1')
      if (t) line.push({ t, ...style })
    }
    while ((m = re.exec(raw))) {
      push(raw.slice(last, m.index))
      last = re.lastIndex
      const codes = (m[1] ?? "").split(';')
      style = {}
      for (let i = 0; i < codes.length; i++) {
        const c = codes[i]
        if (c === '1') style.b = true
        else if (c === '3') style.i = true
        else if (c === '4') style.u = true
        else if (c === '9') style.s = true
        else if (c === '38' && codes[i + 1] === '2') {
          const hex = codes.slice(i + 2, i + 5).map(n => Number(n).toString(16).padStart(2, '0')).join('')
          style.c = '#' + hex
          i += 4
        }
      }
    }
    push(raw.slice(last))
    out.push(line)
  }
  return out
}

const cache = new Map<string, Line[]>()

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'paint-pane', description: 'Show the last reply painted, in a pane' })
    return next(e)
  })

  on('command.run', { command: 'paint-pane' }, async $ => {
    await $.ui.open({ id: PANE, title: 'Painted reply' })
    return { text: 'Painted reply pane opened.' }
  })

  on('turn.complete', async ($, e, next) => {
    const done = await next(e)
    if (e.agentId || !e.answer.trim()) return done
    const event = JSON.stringify({ session_id: '', message_id: 'pane-' + e.turnId, delta: e.answer, final: true })
    const ran = await $.process.run([(await $.env.get('HOME')) + '/.local/bin/agent1-paint', 'hook'], { stdin: event, timeoutMs: 10000 })
    let shown = e.answer
    try {
      shown = JSON.parse(ran.stdout).hookSpecificOutput.displayContent ?? e.answer
    } catch {}
    await update($, lines, () => parse(shown))
    return done
  })

  // Paint each reply block in place: the drawing changes, the stored text
  // does not. A painter that fails leaves the block as Claude Code draws it.
  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    if (e.surface !== 'terminal' || e.props.isSummary || !e.props.text.trim()) return next(e)
    let painted = cache.get(e.props.text)
    if (!painted) {
      const event = JSON.stringify({ session_id: '', message_id: 'inline-' + Date.now(), delta: e.props.text, final: true })
      const ran = await $.process.run([(await $.env.get('HOME')) + '/.local/bin/agent1-paint', 'hook'], { stdin: event, timeoutMs: 10000 })
      try {
        painted = parse(JSON.parse(ran.stdout).hookSpecificOutput.displayContent)
      } catch {
        return next(e)
      }
      cache.set(e.props.text, painted)
      if (cache.size > 200) cache.delete(cache.keys().next().value!)
    }
    const { Box, Text } = $.ui.resolve(e)
    return (
      <Box flexDirection="row" marginTop={1}>
        <Box width={2} flexShrink={0}>
          <Text>{e.props.isFirstOfReply ? '●' : ' '}</Text>
        </Box>
        <Box flexDirection="column" flexGrow={1}>
        {painted.map(line => (
          <Text>
            {line.length === 0 ? ' ' : line.map(r => (
              <Text color={r.c} bold={r.b} italic={r.i} underline={r.u} strikethrough={r.s}>{r.t}</Text>
            ))}
          </Text>
        ))}
        </Box>
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    const all = await read($, lines)
    return (
      <Box flexDirection="column">
        {all.length === 0 && <Text dimColor>No reply yet.</Text>}
        {all.map(line => (
          <Text>
            {line.length === 0 ? ' ' : line.map(r => (
              <Text color={r.c} bold={r.b} italic={r.i} underline={r.u} strikethrough={r.s}>{r.t}</Text>
            ))}
          </Text>
        ))}
      </Box>
    )
  })
}

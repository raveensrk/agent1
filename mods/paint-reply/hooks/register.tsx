// paint-reply: paints each assistant reply block in place with agent1-paint
// (bat, Pandoc syntax), since Claude Code ignores MessageDisplay output.
// /paint-pane also opens a pane with the last reply painted.
// While a main-loop turn runs, a block not yet painted is held behind a dim
// line, so plain text never shows before the painted one.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Line } from '../types'
import { parse } from './parse'

const PANE = 'paint-pane'
const last = atom({ plugin: 'paint-reply', key: 'last' } as const, '', { shape: 'last-1' })
const busy = atom({ plugin: 'paint-reply', key: 'busy' } as const, false, { shape: 'busy-1' })
const cache = new Map<string, Line[]>()
let built = -1 // the painter's mtime when the cache was filled

// paint runs agent1-paint on text, cached by text; null when it fails or is off.
// A rebuilt painter empties the cache, so a fix shows on the next draw.
async function paint($: EngineInterface, text: string): Promise<Line[] | null> {
  const bin = (await $.env.get('HOME')) + '/.local/bin/agent1-paint'
  const mtime = await $.fs.stat(bin).then(s => s.mtimeMs, () => built)
  if (mtime !== built) {
    cache.clear()
    built = mtime
  }
  const hit = cache.get(text)
  if (hit) return hit
  const event = JSON.stringify({ session_id: '', message_id: 'mod-' + Date.now(), delta: text, final: true })
  const ran = await $.process.run([bin, 'hook'], { stdin: event, timeoutMs: 10000 })
  let lines: Line[]
  try {
    lines = parse(JSON.parse(ran.stdout).hookSpecificOutput.displayContent)
  } catch {
    return null
  }
  cache.set(text, lines)
  if (cache.size > 200) cache.delete(cache.keys().next().value!)
  return lines
}

function drawLines(Text: ReturnType<EngineInterface['ui']['resolve']>['Text'], lines: Line[]) {
  return lines.map(line => (
    <Text>
      {line.length === 0 ? ' ' : line.map(r => (
        <Text color={r.c} backgroundColor={r.bg} bold={r.b} italic={r.i} underline={r.u} strikethrough={r.s}>{r.t}</Text>
      ))}
    </Text>
  ))
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'paint-pane', description: 'Show the last reply painted, in a pane' })
    return next(e)
  })

  on('command.run', { command: 'paint-pane' }, async $ => {
    await $.ui.open({ id: PANE, title: 'Painted reply' })
    return { text: 'Painted reply pane opened.' }
  })

  // A main-loop turn holds unpainted blocks; its end, by any reason, frees them.
  on('turn.start', async ($, e, next) => {
    if (!e.agentId) await update($, busy, () => true)
    return next(e)
  })

  // Only the text is kept: the pane paints it when drawn.
  on('turn.complete', async ($, e, next) => {
    const done = await next(e)
    if (!e.agentId) {
      if (e.answer.trim()) await update($, last, () => e.answer)
      await update($, busy, () => false)
    }
    return done
  })

  // Paint each reply block in place: the drawing changes, the stored text
  // does not. A painter that fails leaves the block as Claude Code draws it.
  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    if (e.surface !== 'terminal' || e.props.isSummary || !e.props.text.trim()) return next(e)
    const { Box, Text } = $.ui.resolve(e)
    const held = (await read($, busy)) && !cache.has(e.props.text)
    const lines = held ? null : await paint($, e.props.text)
    if (!held && !lines) return next(e)
    return (
      <Box flexDirection="row" marginTop={1}>
        <Box width={2} flexShrink={0}>
          <Text>{e.props.isFirstOfReply ? '●' : ' '}</Text>
        </Box>
        <Box flexDirection="column" flexGrow={1}>
          {lines ? drawLines(Text, lines) : <Text dimColor>…writing</Text>}
        </Box>
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    const text = await read($, last)
    const lines = text ? await paint($, text) : null
    return (
      <Box flexDirection="column">
        {!text && <Text dimColor>No reply yet.</Text>}
        {text && !lines && <Text>{text}</Text>}
        {lines && drawLines(Text, lines)}
      </Box>
    )
  })
}

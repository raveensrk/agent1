// The mod's on/off switches. Each part is on until turned off with
// `/quiet-spinner PART off`. The parts turned off are kept in $.store, so a choice
// lasts into later sessions; a session already open keeps its own.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, On } from 'claude-code'

const PARTS: Record<string, string> = {
  numbers: 'hide the time, tokens and thinking in the spinner line',
  turn: 'hide the line after a turn',
}
const off = atom({ plugin: 'quiet-spinner', key: 'off' } as const, [] as string[], { shape: 'off-1' })

export async function isOn($: EngineInterface, part: string): Promise<boolean> {
  return !(await read($, off)).includes(part)
}

export function addSwitches(on: On) {
  on('session.start', async ($, e, next) => {
    const saved = await $.store.get('off')
    if (Array.isArray(saved)) await update($, off, () => saved.map(String))
    await $.command.register({
      name: 'quiet-spinner',
      description: 'Turn parts of quiet-spinner on or off, or show them',
      argumentHint: `[${Object.keys(PARTS).join('|')}|all] [on|off]`,
      immediate: true,
    })
    return next(e)
  })

  on('command.run', { command: 'quiet-spinner' }, async ($, e) => {
    const [part = '', to = '', ...rest] = e.args.trim().split(/\s+/)
    // `/quiet-spinner off` is short for `/quiet-spinner all off`.
    const [name, want] = part === 'on' || part === 'off' ? ['all', part] : [part, to]
    const names = name === 'all' ? Object.keys(PARTS) : [name]
    if (name) {
      if (rest.length || !names.every(n => Object.hasOwn(PARTS, n)) || (want !== 'on' && want !== 'off'))
        return { text: `usage: /quiet-spinner [${Object.keys(PARTS).join('|')}|all] [on|off]` }
      const kept = (await read($, off)).filter(n => !names.includes(n))
      const now = want === 'off' ? [...kept, ...names] : kept
      await $.store.set('off', now)
      await update($, off, () => now)
    }
    const list = await read($, off)
    const rows = Object.entries(PARTS).map(([n, about]) => `${n.padEnd(8)} ${list.includes(n) ? 'off' : 'on '}  ${about}`).join('\n')
    return { text: `\n${rows}` }
  })
}

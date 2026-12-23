// quiet-spinner: draws the terminal's spinner line as the star and its word,
// without the elapsed time, token count and thinking label. Claude Code draws
// those itself and has no setting for them, so the whole line is replaced.
// The line that closes a turn is hidden too.
import { atom, read, update } from 'claude-code'
import type { BuiltinToolResults, Register } from 'claude-code'

import { addSwitches, isOn } from './switches'

// The open tasks of Claude Code's task list, by id (a TodoWrite one by its text).
const open = atom({ plugin: 'quiet-spinner', key: 'open' } as const, [] as string[], { shape: 'open-1' })

export const register: Register = on => {
  addSwitches(on)

  // Claude Code draws its task list as part of the spinner line, so its own
  // line stays while a task is open. A subagent's tasks are not in that list.
  on('tool.call', { tool: 'TaskCreate' }, async ($, e, next) => {
    const done = await next(e)
    const id = (done.result as BuiltinToolResults['TaskCreate'] | undefined)?.task?.id
    if (id && !e.agentId) await update($, open, ids => [...ids, id])
    return done
  })
  on('tool.call', { tool: 'TaskUpdate' }, async ($, e, next) => {
    const done = await next(e)
    const isClosed = e.status === 'completed' || e.status === 'deleted'
    if ((done.result as BuiltinToolResults['TaskUpdate'] | undefined)?.success && isClosed && !e.agentId) await update($, open, ids => ids.filter(id => id !== e.taskId))
    return done
  })
  on('tool.call', { tool: 'TodoWrite' }, async ($, e, next) => {
    const done = await next(e)
    const todos = (done.result as BuiltinToolResults['TodoWrite'] | undefined)?.newTodos
    if (todos && !e.agentId) await update($, open, () => todos.filter(t => t.status !== 'completed').map(t => t.content))
    return done
  })

  on('ui.render', { component: 'Spinner' }, async ($, e, next) => {
    if (e.surface !== 'terminal' || !(await isOn($, 'numbers')) || (await read($, open)).length) return next(e)
    const { Box, Client } = $.ui.resolve(e)
    const { word, message, suffix } = e.props
    const text = message ?? word
    return (
      <Box marginTop={1}>
        <Client key="line" module="./line.tsx" props={{ text: text.endsWith('…') ? text : text + suffix }} />
      </Box>
    )
  })

  // The line that closes a turn (`Baked for 3s · done 5:56 PM`) draws empty.
  // It stays while it says what background work it waits on, and in ctrl+o.
  on('ui.render', { component: 'TurnDuration' }, async ($, e, next) => {
    if (e.props.waitingFor || e.props.isExpanded || !(await isOn($, 'turn'))) return next(e)
    const { Box } = $.ui.resolve(e)
    return <Box />
  })
}

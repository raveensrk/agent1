// quiet-spinner: draws the terminal's spinner line as the star and its word,
// without the elapsed time, token count and thinking label. Claude Code draws
// those itself and has no setting for them, so the whole line is replaced.
// The line that closes a turn is hidden too.
import type { Register } from 'claude-code'

import { addSwitches, isOn } from './switches'

export const register: Register = on => {
  addSwitches(on)

  on('ui.render', { component: 'Spinner' }, async ($, e, next) => {
    if (e.surface !== 'terminal' || !(await isOn($, 'numbers'))) return next(e)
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

// quiet-spinner: draws the terminal's spinner line as the star and its word,
// without the elapsed time, token count and thinking label. Claude Code draws
// those itself and has no setting for them, so the whole line is replaced.
import type { Register } from 'claude-code'

export const register: Register = on => {
  on('ui.render', { component: 'Spinner' }, async ($, e, next) => {
    if (e.surface !== 'terminal') return next(e)
    const { Box, Client, Text } = $.ui.resolve(e)
    const { word, message, suffix } = e.props
    const text = message ?? word
    return (
      <Box marginTop={1}>
        <Client key="star" module="./star.tsx" width={2} height={1} />
        <Text color="claude">{text}{text.endsWith('…') ? '' : suffix}</Text>
      </Box>
    )
  })
}

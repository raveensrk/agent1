// The spinner's star and word, animated on the surface's clock: the star
// cycles through Claude Code's own frames and a light band sweeps the word.
// Both rest for a viewer who asked for less motion.
import type { ClientModule } from 'claude-code'

const FRAMES = ['·', '✢', '✳', '✶', '✻', '✽', '✻', '✶', '✳', '✢']
const BAND = 3 // letters lit at once
const REST = 10 // ticks between two sweeps

const Line: ClientModule<{ text: string }, number> = ({ text }, surface) => {
  const { Text } = surface.elements
  if (surface.state === undefined) {
    surface.setState(0)
    surface.every(120, () => {
      if (!surface.isMotionReduced) surface.setState((surface.state ?? 0) + 1)
    })
  }
  if (surface.isMotionReduced) return <Text color="claude">✳ {text}</Text>
  const tick = surface.state ?? 0
  const letters = [...text]
  const end = tick % (letters.length + BAND + REST)
  const start = Math.max(0, end - BAND)
  return (
    <Text color="claude">
      {FRAMES[tick % FRAMES.length]} {letters.slice(0, start).join('')}
      <Text color="claudeShimmer">{letters.slice(start, end).join('')}</Text>
      {letters.slice(end).join('')}
    </Text>
  )
}

export default Line

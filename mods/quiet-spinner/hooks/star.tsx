// The spinner's star, cycling through Claude Code's own frames on the
// surface's clock. It rests on ✳ for a viewer who asked for less motion.
import type { ClientModule } from 'claude-code'

const FRAMES = ['·', '✢', '✳', '✶', '✻', '✽', '✻', '✶', '✳', '✢']

const Star: ClientModule<null, number> = (_, surface) => {
  const { Text } = surface.elements
  if (surface.state === undefined) {
    surface.setState(0)
    surface.every(120, () => {
      if (!surface.isMotionReduced) surface.setState(((surface.state ?? 0) + 1) % FRAMES.length)
    })
  }
  return <Text color="claude">{surface.isMotionReduced ? '✳' : FRAMES[surface.state ?? 0]}</Text>
}

export default Star

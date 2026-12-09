import { expect, test } from 'claude-code/testing'

import { parse } from './parse'

test('a color, bold and a reset make styled runs', async () => {
  const lines = parse('\x1b[1;38;2;255;135;255mHi\x1b[0m there')
  expect(lines.length).toBe(1)
  expect(lines[0]![0]).toEqual({ t: 'Hi', b: true, c: '#ff87ff' })
  expect(lines[0]![1]).toEqual({ t: ' there' })
})

test('escaped markers lose their backslash, a real one stays', async () => {
  const lines = parse('\\*\\*bold\\*\\* and \\\\n')
  expect(lines[0]![0]!.t).toBe('**bold** and \\n')
})

test('each line is its own array, an empty line has no runs', async () => {
  const lines = parse('a\n\nb')
  expect(lines.length).toBe(3)
  expect(lines[1]!.length).toBe(0)
})

test('a background color is kept', () => {
  const [line] = parse('\x1b[38;2;0;0;0;48;2;255;215;95mmarked\x1b[0m')
  expect(line).toEqual([{ t: 'marked', c: '#000000', bg: '#ffd75f' }])
})

test('the hair space after a URL is dropped', () => {
  const [line] = parse('\x1b[38;2;1;2;3mhttps://example.com\u200a\x1b[0m)')
  expect(line?.[0]?.t).toBe('https://example.com')
})

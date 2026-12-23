import { expect, test } from 'claude-code/testing'

const SPINNER = {
  plugin: 'quiet-spinner',
  component: 'Spinner',
  requestId: 'main',
  props: { word: 'Baking', message: null, suffix: '…', mode: 'thinking' },
} as const

test('the star and word show with no numbers, and move', async $ => {
  const ui = await $.ui.mount({ ...SPINNER, surface: 'terminal' })
  const line = async () => (await ui.find({ type: 'Text', in: 'line' }))?.text
  const lit = async () => (await ui.findAll({ type: 'Text', in: 'line' }))[1]?.text
  expect(await line()).toBe('· Baking…')
  await ui.advance(480)
  expect(await line()).toBe('✻ Baking…')
  expect(await lit()).toBe('aki')
  await ui.unmount()
})

test('a message replaces the word, with one ellipsis', async $ => {
  const props = { ...SPINNER.props, message: 'Compacting…' }
  const ui = await $.ui.mount({ ...SPINNER, props, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', in: 'line' }))?.text).toBe('· Compacting…')
  await ui.unmount()
})

test('other surfaces keep their own line', async ($, on) => {
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  const ui = await $.ui.mount({ ...SPINNER, surface: 'desktop' })
  expect((await ui.find({ type: 'Text' }))?.text).toBe('engine')
  await ui.unmount()
})

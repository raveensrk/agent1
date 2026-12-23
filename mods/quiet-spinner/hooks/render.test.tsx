import { expect, test } from 'claude-code/testing'

const SPINNER = {
  plugin: 'quiet-spinner',
  component: 'Spinner',
  requestId: 'main',
  props: { word: 'Baking', message: null, suffix: '…', mode: 'thinking' },
} as const

test('the word shows with no numbers', async $ => {
  const ui = await $.ui.mount({ ...SPINNER, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /Baking/ }))?.text).toBe('Baking…')
  await ui.unmount()
})

test('the star moves with the clock', async $ => {
  const ui = await $.ui.mount({ ...SPINNER, surface: 'terminal' })
  const star = async () => (await ui.find({ type: 'Text', text: /^[·✢✳✶✻✽]$/, in: 'star' }))?.text
  expect(await star()).toBe('·')
  await ui.advance(240)
  expect(await star()).toBe('✳')
  await ui.unmount()
})

test('a message replaces the word, with one ellipsis', async $ => {
  const props = { ...SPINNER.props, message: 'Compacting…' }
  const ui = await $.ui.mount({ ...SPINNER, props, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /Compacting/ }))?.text).toBe('Compacting…')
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

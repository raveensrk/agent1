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

test('the numbers turn off and on', async ($, on) => {
  on('store.set', () => ({ value: undefined }))
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  const isEngine = async () => {
    const ui = await $.ui.mount({ ...SPINNER, surface: 'terminal' })
    const found = await ui.find({ type: 'Text', text: /^engine$/ })
    await ui.unmount()
    return Boolean(found)
  }
  const run = (args: string) => $.command.run({ command: 'quiet-spinner', args } as any)
  expect(await isEngine()).toBe(false)
  await run('numbers off')
  expect(await isEngine()).toBe(true)
  await run('on')
  expect(await isEngine()).toBe(false)
})

test('an open task brings back the engine line, which holds the task list', async ($, on) => {
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  on('tool.call', { tool: 'TaskCreate' }, () => ({ result: { task: { id: '1', subject: 'Draft' } } }) as any)
  on('tool.call', { tool: 'TaskUpdate' }, () => ({ result: { success: true, taskId: '1', updatedFields: ['status'] } }) as any)
  const isEngine = async () => {
    const ui = await $.ui.mount({ ...SPINNER, surface: 'terminal' })
    const found = await ui.find({ type: 'Text', text: /^engine$/ })
    await ui.unmount()
    return Boolean(found)
  }
  const set = (status: string) => $.tool.call({ tool: 'TaskUpdate', taskId: '1', status } as any)
  expect(await isEngine()).toBe(false)
  await $.tool.call({ tool: 'TaskCreate', subject: 'Draft', description: 'x' } as any)
  expect(await isEngine()).toBe(true)
  await set('in_progress')
  expect(await isEngine()).toBe(true)
  await set('completed')
  expect(await isEngine()).toBe(false)
})

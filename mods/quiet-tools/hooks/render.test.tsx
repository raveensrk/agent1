import { expect, test } from 'claude-code/testing'

const BASH = { command: 'seq 1 20', description: 'Count to 20' }

// Each hook here stands for the engine beneath the mod.
function engine(on: any, saved?: unknown) {
  const store = new Map<string, unknown>(saved === undefined ? [] : [['off', saved]])
  on('store.get', (_: unknown, e: any) => ({ value: store.get(e.key) }))
  on('store.set', (_: unknown, e: any) => (store.set(e.key, e.value), { value: undefined }))
  on('command.register', () => ({ value: { command: 'quiet-tools' } }))
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('ui.render', ($: any, e: any) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  return store
}

async function shown($: any, component: string, props: object, surface = 'terminal') {
  const base = { tool_use_id: 't1', tool: 'Bash', input: BASH, isRunning: false, isErrored: false, isInterrupted: false }
  const own = component === 'ToolUse' ? base : component === 'ToolResult' ? { tool_use_id: 't1', tool: 'Bash', output: {}, isErrored: false } : {}
  const ui = await $.ui.mount({ plugin: 'quiet-tools', component, requestId: 't1', props: { ...own, ...props }, surface })
  const text = (await ui.find({ type: 'Text' }))?.text
  await ui.unmount()
  return text
}

test('a call is one line: its description, or its tool and target', async ($, on) => {
  engine(on)
  expect(await shown($, 'ToolUse', {})).toBe('● Count to 20')
  expect(await shown($, 'ToolUse', { input: { command: 'x', description: 'two\n lines' } })).toBe('● two lines')
  expect(await shown($, 'ToolUse', { tool: 'Edit', input: { file_path: '/home/demo/a b.tsx' } })).toBe('● Edit a b.tsx')
  expect(await shown($, 'ToolUse', { input: { command: 'x' } })).toBe('● Run a command')
  expect(await shown($, 'ToolUse', { tool: 'Odd', input: undefined })).toBe('● Odd')
})

test('expanded, interrupted, other surfaces and questions stay as they are', async ($, on) => {
  engine(on)
  expect(await shown($, 'ToolUse', { isExpanded: true })).toBe('engine')
  expect(await shown($, 'ToolUse', { isInterrupted: true })).toBe('engine')
  expect(await shown($, 'ToolUse', {}, 'desktop')).toBe('engine')
  expect(await shown($, 'ToolUse', { tool: 'AskUserQuestion' })).toBe('engine')
  expect(await shown($, 'ToolResult', { isExpanded: true })).toBe('engine')
})

test('a live group shows the running call, a finished one is the engine\'s', async ($, on) => {
  engine(on)
  const call = { tool: 'Bash', isErrored: false, isInterrupted: false }
  const calls = [{ ...call, input: BASH, isRunning: true }, { ...call, input: { description: 'Next' }, isRunning: false }]
  expect(await shown($, 'ToolGroup', { calls, isActive: true, isExpanded: false })).toBe('● Count to 20')
  expect(await shown($, 'ToolGroup', { calls, isActive: false, isExpanded: false })).toBe('engine')
  const failed = [calls[1], { ...calls[1], isErrored: true }]
  expect(await shown($, 'ToolGroup', { calls: failed, isActive: false, isExpanded: false })).toBe('● Ran 2 tools · 1 failed')
})

test('each part turns off and on alone, and is saved', async ($, on) => {
  const store = engine(on)
  const run = (args: string) => $.command.run({ command: 'quiet-tools', args } as any)
  const now = async () => [
    await shown($, 'ToolUse', {}),
    await shown($, 'ToolResult', {}),
    await shown($, 'ToolResult', { tool: 'Edit' }),
    await shown($, 'ToolResult', { isErrored: true }),
    await shown($, 'ToolProgress', { tool_use_id: 't1', kind: 'background_hint', text: 'ctrl+b' }),
  ].map(t => (t === 'engine' ? 'off' : 'on')).join(' ')

  expect(await now()).toBe('on on on on on')
  for (const [part, want] of [['calls', 'off on on on on'], ['output', 'on off on on on'], ['diffs', 'on on off on on'], ['errors', 'on on on off on'], ['hint', 'on on on on off']]) {
    await run(`${part} off`)
    expect(await now()).toBe(want)
    expect(store.get('off')).toEqual([part])
    await run(`${part} on`)
  }
  await run('off')
  expect(await now()).toBe('off off off off off')
  await run('on')
  expect(await now()).toBe('on on on on on')
  expect((await run('bogus off') as any).text).toMatch(/^usage/)
  expect((await run('diffs maybe') as any).text).toMatch(/^usage/)
  expect(await now()).toBe('on on on on on')
})

test('a saved choice comes back in a new session', async ($, on) => {
  engine(on, ['diffs'])
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true } as any)
  expect(await shown($, 'ToolResult', { tool: 'Edit' })).toBe('engine')
  expect(await shown($, 'ToolResult', {})).toBe(undefined)
})

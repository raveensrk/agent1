import { expect, test } from 'claude-code/testing'

const painted = JSON.stringify({
  hookSpecificOutput: { displayContent: '\x1b[1;38;2;255;135;255mHi\x1b[0m there' },
})

test('a reply block is drawn painted, with the bullet', async ($, on) => {
  on('command.register', () => ({ value: { command: 'paint-pane' } }))
  on('env.get', () => ({ value: '/home/demo' }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: painted, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))

  const ui = await $.ui.mount({
    plugin: 'paint-reply',
    component: 'AssistantMessage',
    surface: 'terminal',
    props: { text: '**Hi** there', isFirstOfReply: true },
  })

  expect((await ui.find({ type: 'Text', text: /●/ }))?.text).toBe('●')
  expect((await ui.find({ type: 'Text', text: /^Hi$/ }))?.text).toBe('Hi')
  await ui.unmount()
})

test('a painter that fails leaves the block to the engine', async ($, on) => {
  on('env.get', () => ({ value: '/home/demo' }))
  on('process.run', () => ({ value: { exitCode: 1, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })

  const ui = await $.ui.mount({
    plugin: 'paint-reply',
    component: 'AssistantMessage',
    surface: 'terminal',
    props: { text: 'plain', isFirstOfReply: true },
  })

  expect((await ui.find({ type: 'Text', text: /engine/ }))?.text).toBe('engine')
  await ui.unmount()
})

test('a rebuilt painter repaints a block it painted before', async ($, on) => {
  let mtime = 1
  let word = 'Old'
  on('env.get', () => ({ value: '/home/demo' }))
  on('fs.stat', () => ({ value: { kind: 'file', size: 1, mtimeMs: mtime } }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: JSON.stringify({ hookSpecificOutput: { displayContent: word } }), stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  const draw = async () => {
    const ui = await $.ui.mount({
      plugin: 'paint-reply',
      component: 'AssistantMessage',
      surface: 'terminal',
      props: { text: 'same text', isFirstOfReply: true },
    })
    const found = (await ui.find({ type: 'Text', text: /^(Old|New)$/ }))?.text
    await ui.unmount()
    return found
  }

  expect(await draw()).toBe('Old')
  word = 'New'
  expect(await draw()).toBe('Old')
  mtime = 2
  expect(await draw()).toBe('New')
})

test('an unpainted block is held while a turn runs', async ($, on) => {
  on('env.get', () => ({ value: '/home/demo' }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: painted, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('turn.start', () => ({ turnId: 't1' }))
  await $.turn.start({ text: 'hi', turnId: 't1' })
  const ui = await $.ui.mount({
    plugin: 'paint-reply',
    component: 'AssistantMessage',
    surface: 'terminal',
    props: { text: '**Hi** half', isFirstOfReply: true },
  })
  expect((await ui.find({ type: 'Text', text: /writing/ }))?.text).toBe('…writing')
  expect(await ui.find({ type: 'Text', text: /half/ })).toBe(undefined)
  await ui.unmount()
})

// quiet-tools: draws each tool call as one line, its description or its tool
// and target, and hides the command, output, diff, error text and ctrl+b hint
// under it. ctrl+o still shows everything; the stored transcript is untouched.
import type { Register } from 'claude-code'

import { addSwitches, isOn } from './switches'

// Their rows are for the person to read, so they stay as Claude Code draws them.
const KEEP = ['AskUserQuestion', 'ExitPlanMode', 'mcp__easel__chart']
const DIFFS = ['Edit', 'Write', 'NotebookEdit']
const TARGETS = ['file_path', 'notebook_path', 'pattern', 'path', 'query', 'url', 'skill']

// The one line for a call: what the model said it does, else tool and target.
export function summary(tool: string, input: unknown): string {
  const fields = (input ?? {}) as Record<string, unknown>
  if (typeof fields.description === 'string' && fields.description.trim()) return fields.description
  const key = TARGETS.find(k => typeof fields[k] === 'string' && fields[k])
  if (!key) return tool === 'Bash' ? 'Run a command' : tool
  const target = String(fields[key])
  return `${tool} ${key.endsWith('path') ? target.split('/').filter(Boolean).pop() ?? target : target}`
}

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

export const register: Register = on => {
  addSwitches(on)

  on('ui.render', { component: 'ToolUse' }, async ($, e, next) => {
    const { tool, input, isErrored, isExpanded, isInterrupted, isRunning } = e.props
    if (e.surface !== 'terminal' || isExpanded || isInterrupted || KEEP.includes(tool)) return next(e)
    if (!(await isOn($, 'calls'))) return next(e)
    const { Box, Text } = $.ui.resolve(e)
    return (
      <Box marginTop={1}>
        <Text wrap="truncate-end">
          <Text color={isErrored ? 'error' : isRunning ? 'inactive' : 'success'}>●</Text> {oneLine(summary(tool, input))}
        </Text>
      </Box>
    )
  })

  // The live group shows the call that runs now. A finished one is Claude Code's
  // own line (`Read 3 files, ran 2 shell commands`), but with a failed call that
  // line can carry the command and the reason under it, so it is drawn here.
  on('ui.render', { component: 'ToolGroup' }, async ($, e, next) => {
    const { calls, isActive, isExpanded } = e.props
    const call = calls.find(c => c.isRunning) ?? calls.at(-1)
    if (e.surface !== 'terminal' || isExpanded || !call) return next(e)
    const failed = calls.filter(c => c.isErrored).length
    if (!isActive && !failed) return next(e)
    if (!(await isOn($, isActive ? 'calls' : 'errors'))) return next(e)
    const { Box, Text } = $.ui.resolve(e)
    const text = isActive ? oneLine(summary(call.tool, call.input)) : `Ran ${calls.length} tool${calls.length > 1 ? 's' : ''} · ${failed} failed`
    return (
      <Box marginTop={1}>
        <Text wrap="truncate-end"><Text color={isActive ? 'inactive' : 'error'}>●</Text> {text}</Text>
      </Box>
    )
  })

  on('ui.render', { component: 'ToolResult' }, async ($, e, next) => {
    const { tool, isErrored, isExpanded } = e.props
    if (e.surface !== 'terminal' || isExpanded || KEEP.includes(tool)) return next(e)
    if (!(await isOn($, isErrored ? 'errors' : DIFFS.includes(tool) ? 'diffs' : 'output'))) return next(e)
    const { Box } = $.ui.resolve(e)
    return <Box />
  })

  on('ui.render', { component: 'ToolProgress' }, async ($, e, next) => {
    if (e.surface !== 'terminal' || !(await isOn($, 'hint'))) return next(e)
    const { Box } = $.ui.resolve(e)
    return <Box />
  })
}

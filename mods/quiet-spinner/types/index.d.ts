export type Off = string[]
export type Open = string[]

declare module 'claude-code' {
  interface PluginState {
    'quiet-spinner': { off: Shaped<Off>; open: Shaped<Open> }
  }
}

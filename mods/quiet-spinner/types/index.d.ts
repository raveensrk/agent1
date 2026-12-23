export type Off = string[]

declare module 'claude-code' {
  interface PluginState {
    'quiet-spinner': { off: Shaped<Off> }
  }
}

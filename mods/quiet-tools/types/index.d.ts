export type Off = string[]

declare module 'claude-code' {
  interface PluginState {
    'quiet-tools': { off: Shaped<Off> }
  }
}

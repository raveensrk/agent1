export type Run = { t: string; c?: string; b?: boolean; i?: boolean; u?: boolean; s?: boolean }
export type Line = Run[]

declare module 'claude-code' {
  interface PluginState {
    'paint-pane': { lines: Shaped<Line[]> }
  }
}

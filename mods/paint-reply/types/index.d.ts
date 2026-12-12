export type Run = { t: string; c?: string; bg?: string; b?: boolean; i?: boolean; u?: boolean; s?: boolean }
export type Line = Run[]

declare module 'claude-code' {
  interface PluginState {
    'paint-reply': { last: Shaped<string>; busy: Shaped<boolean> }
  }
}

import type { Line, Run } from '../types'

// parse turns bat's SGR codes into styled runs, one array per line. The
// painter escapes markers for Claude Code's Markdown pass; a pane has none,
// so the backslashes go.
export function parse(text: string): Line[] {
  const out: Line[] = []
  for (const raw of text.split('\n')) {
    const line: Run[] = []
    let style: Omit<Run, 't'> = {}
    let last = 0
    const re = /\x1b\[([0-9;]*)m/g
    let m: RegExpExecArray | null
    const push = (t: string) => {
      t = t.replace(/\\([\\`*_{}\[\]()#+\-.!|~^=:<>@$"'])/g, '$1')
      t = t.replace(/\u200a$/, '') // the painter's hair space after a URL
      if (t) line.push({ t, ...style })
    }
    while ((m = re.exec(raw))) {
      push(raw.slice(last, m.index))
      last = re.lastIndex
      const codes = (m[1] ?? "").split(';')
      style = {}
      for (let i = 0; i < codes.length; i++) {
        const c = codes[i]
        if (c === '1') style.b = true
        else if (c === '3') style.i = true
        else if (c === '4') style.u = true
        else if (c === '9') style.s = true
        else if ((c === '38' || c === '48') && codes[i + 1] === '2') {
          const hex = '#' + codes.slice(i + 2, i + 5).map(n => Number(n).toString(16).padStart(2, '0')).join('')
          if (c === '38') style.c = hex
          else style.bg = hex
          i += 4
        }
      }
    }
    push(raw.slice(last))
    out.push(line)
  }
  return out
}

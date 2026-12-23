// ruby.js: Ruby, where Rails finds a file by the names in it, with no word of it in the code.
import { each } from './each.js'
import { isRoutes, rails } from './rails.js'

export function ruby(text, lines, out) {
  each(text, lines, /^\s*require_relative\s+['"]([^'"\n]+)/gm, ([, spec], line) => out.use(line, `./${spec}`))
  each(text, lines, /^\s*(?:require|load)\s+['"]([^'"\n]+)/gm, ([, spec], line) => out.use(line, spec))
  const own = new Set()
  each(text, lines, /^\s*(?:class|module)\s+([A-Z][\w:]*)/gm, ([, name], line) => {
    own.add(name)
    out.name(line, name)
  })
  const seen = new Set()
  each(text, lines, /(?<![\w:.'"/])([A-Z]\w*(?:::[A-Z]\w*)*)/g, ([, name], line) => {
    if (own.has(name) || seen.has(name) || seen.size > 120 || /^[A-Z0-9_]+$/.test(name)) return
    seen.add(name)
    out.use(line, name, 'const')
  })
  if (isRoutes(out.path)) rails(text, lines, out)
  // What a controller answers with is public; its helpers stand after the word private.
  if (/(^|\/)app\/controllers\//.test(out.path)) each(text.replace(/^\s*(?:private|protected)\s*$[\s\S]*/m, ''), lines, /^\s+def\s+(\w+)/gm, ([, name], line) => out.offer(line, 'action', name))
  each(text, lines, /\bcreate_table\s+[:"'](\w+)/g, ([, name], line) => out.offer(line, 'table', name))
  each(text, lines, /\bENV(?:\.fetch\(|\[)\s*['"](\w+)/g, ([, name], line) => out.offer(line, 'setting', name))
  if (/\.rake$|(^|\/)Rakefile$/.test(out.path)) each(text, lines, /^\s*task\s+:?['"]?(\w+)/gm, ([, name], line) => out.offer(line, 'command', name))
}

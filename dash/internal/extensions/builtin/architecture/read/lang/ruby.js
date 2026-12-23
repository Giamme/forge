// ruby.js: Ruby, where Rails finds a file by the names in it, with no word of it in the code.
import { address, each, under } from './each.js'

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
  if (/routes(\/.*)?\.rb$/.test(out.path)) {
    const at = under(text, [...text.matchAll(/^[ \t]*(?:namespace\s+[:'"]([\w/-]+)|scope\s+(?:path:\s*)?['"]([^'"\n]+)|resources?\s+:(\w+)[^\n]*\bdo\b)/gm)].map((one) => [lines.at(one.index), one[1] ?? one[2] ?? one[3]]))
    each(text, lines, /^\s*(get|post|put|patch|delete)\s+(?:['"]([^'"\n]+)|:(\w+))/gm, ([, method, path, name], line) => out.offer(line, 'route', `${method.toUpperCase()} ${address(at(line), path ?? name)}`))
    each(text, lines, /^\s*resources?\s+:(\w+)/gm, ([, name], line) => out.offer(line, 'route', `ANY ${address(at(line), name)}`))
  }
  each(text, lines, /\bcreate_table\s+[:"'](\w+)/g, ([, name], line) => out.offer(line, 'table', name))
  each(text, lines, /\bENV(?:\.fetch\(|\[)\s*['"](\w+)/g, ([, name], line) => out.offer(line, 'setting', name))
  if (/\.rake$|(^|\/)Rakefile$/.test(out.path)) each(text, lines, /^\s*task\s+:?['"]?(\w+)/gm, ([, name], line) => out.offer(line, 'command', name))
}

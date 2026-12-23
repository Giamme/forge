// rust.js: Rust, where a use names a tree of paths.
import { each, extents } from './each.js'

// paths writes a use's tree out: a::{b, c::{d, e}} is a::b, a::c::d and a::c::e.
export function paths(tree) {
  const open = tree.indexOf('{')
  if (open < 0) return [tree.replace(/\s+as\s+\w+/, '').replace(/\s+/g, '')].filter(Boolean)
  const head = tree.slice(0, open).replace(/\s+/g, '')
  const inside = tree.slice(open + 1, tree.lastIndexOf('}') < 0 ? undefined : tree.lastIndexOf('}'))
  const parts = []
  let depth = 0
  let from = 0
  for (let i = 0; i <= inside.length; i++) {
    const c = inside[i]
    if (c === '{') depth++
    else if (c === '}') depth--
    else if ((c === ',' && depth === 0) || i === inside.length) {
      parts.push(inside.slice(from, i))
      from = i + 1
    }
  }
  return parts.filter((part) => part.trim()).flatMap((part) => paths(part).map((path) => (path === 'self' ? head.replace(/::$/, '') : head + path)))
}

// Modules written right in a file: what they use of `super` is this file, and those that hold its tests say nothing
// of its design. [from, to, tests]
function inner(text, lines) {
  const all = [...text.matchAll(/^([ \t]*)((?:#\[[^\n]*\]\s*)*)(?:pub(?:\([^)]*\))?\s+)?mod\s+(\w+)\s*\{/gm)]
  if (!all.length) return []
  const { end } = extents(text)
  return all.map((one) => {
    const line = lines.at(one.index + one[0].length - 1)
    return [line, end(line), /\bcfg\(\s*(test|all\(\s*test)/.test(one[2]) || /^tests?$/.test(one[3])]
  })
}

export function rust(text, lines, out) {
  const modules = inner(text, lines)
  // A module of its own goes by its name before a crate that is called the same: mod git; use git::blame.
  const own = new Set([...text.matchAll(/^(?:pub(?:\([^)]*\))?\s+)?mod\s+(\w+)\s*[;{]/gm)].map(([, name]) => name))
  // The last step of a path is what is taken of the module before it.
  const say = (line, path) => {
    const name = path.replace(/^.*::/, '')
    out.use(line, path, '', path.includes('::') && name !== '*' ? [name] : undefined)
  }
  const use = (line, path) => {
    const around = modules.filter(([from, to]) => line > from && line <= to)
    if (around.some(([, , tests]) => tests)) return
    let said = path
    for (let i = 0; i < around.length; i++) {
      if (!said.startsWith('super::')) return said.startsWith('self::') ? undefined : say(line, said)
      said = said.slice(7)
    }
    // One step up from a module written right here is this file itself.
    if (!around.length && own.has(/^\w+/.exec(said)?.[0])) say(line, `self::${said}`)
    else if (!around.length || said.startsWith('super::')) say(line, said)
    else if (said.includes('::')) say(line, `self::${said}`)
  }
  each(text, lines, /^[ \t]*(?:pub(?:\([^)]*\))?\s+)?use\s+([^;]+);/gm, ([, tree], line) => {
    for (const path of paths(tree)) use(line, path)
  })
  each(text, lines, /^[ \t]*extern\s+crate\s+(\w+)/gm, ([, name], line) => out.use(line, name))
  each(text, lines, /(?<!use\s+)(?<!\w|:)((?:crate|super)::(?:\w+::)*\w+)/g, ([, path], line) => use(line, path))
  each(text, lines, /^[ \t]*pub(?:\([^)\n]*\))?\s+(?:async\s+)?(?:const\s+)?(?:unsafe\s+)?(?:fn|struct|enum|trait|type|const|static)\s+(\w+)/gm, ([, name], line) => out.name(line, name))
  each(text, lines, /\.route\(\s*"([^"\n]+)"\s*,\s*(?:\w+::)*(get|post|put|patch|delete)\b/g, ([, path, method], line) => out.offer(line, 'route', `${method.toUpperCase()} ${path}`))
  each(text, lines, /#\[(get|post|put|patch|delete)\(\s*"([^"\n]+)"/g, ([, method, path], line) => out.offer(line, 'route', `${method.toUpperCase()} ${path}`))
  each(text, lines, /\benv(?:::var(?:_os)?|!)\(\s*"(\w+)"/g, ([, name], line) => out.offer(line, 'setting', name))
}

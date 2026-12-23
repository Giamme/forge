// go.js: Go.
import { address, each, NAMED, under } from './each.js'

export function go(text, lines, out) {
  // An import names a folder; the names used of it tell which of the folder's files are meant.
  const use = (line, name, spec) => {
    const said = name ?? spec.replace(/\/v\d+$/, '').split('/').pop().replace(/^go-|\.go$/g, '')
    const used = /^\w+$/.test(said) && spec.includes('/') && said !== '_' ? [...new Set([...text.matchAll(new RegExp(`\\b${said}\\.([A-Z]\\w*)`, 'g'))].map((m) => m[1]))].slice(0, 60) : []
    out.use(line, spec, '', used.length ? used : undefined)
  }
  each(text, lines, /^import[ \t]+(?:([\w.]+)[ \t]+)?"([^"\n]+)"/gm, ([, name, spec], line) => use(line, name, spec))
  for (const block of text.matchAll(/^import[ \t]*\(([^)]*)\)/gm)) {
    const from = block.index + block[0].indexOf('(') + 1
    for (const one of block[1].matchAll(/^[ \t]*(?:([\w.]+)[ \t]+)?"([^"\n]+)"/gm)) use(lines.at(from + one.index), one[1], one[2])
  }
  each(text, lines, /^package\s+(\w+)/gm, ([, name]) => out.says.length || out.says.push(name))
  each(text, lines, /^(?:func|type|var|const)\s+([A-Z]\w*)/gm, ([, name], line) => out.name(line, name))
  for (const block of text.matchAll(/^(?:type|var|const)[ \t]*\(\n([\s\S]*?)^\)/gm)) {
    const from = block.index + block[0].indexOf('\n') + 1
    for (const one of block[1].matchAll(/^\t([A-Z]\w*)/gm)) out.name(lines.at(from + one.index), one[1])
  }
  // Groups of gin and echo have a name, those of chi a block: r.Route("/orders", func(r chi.Router) { ... }).
  const groups = new Map()
  for (const [, name, of, prefix] of text.matchAll(/\b(\w+)\s*:?=\s*(\w+)\.(?:Group|PathPrefix)\(\s*"([^"\n]*)"/g)) groups.set(name, address(groups.get(of) ?? '', prefix))
  const openers = [...text.matchAll(/\.Route\(\s*"([^"\n]*)"\s*,\s*func\(/g)].map((one) => [lines.at(one.index), one[1]])
  const at = under(text, openers)
  each(text, lines, /\b(\w+)\.(?:HandleFunc|Handle|Get|Post|Put|Patch|Delete|GET|POST|PUT|PATCH|DELETE)\(\s*"((?:[A-Z]+ )?\/[^"\n]*|)"\s*,/g, (match, line) => {
    const verb = /^\w+\.(\w+)/.exec(match[0])[1]
    const [, method, path] = /^([A-Z]+ )?(.*)$/.exec(match[2])
    const before = [at(line), groups.get(match[1])].filter(Boolean)
    if (!path && !before.length) return
    out.offer(line, 'route', `${method?.trim() ?? (/^Handle/.test(verb) ? 'ANY' : verb.toUpperCase())} ${before.length ? address(...before, path) : path}`)
  })
  each(text, lines, /^type\s+(\w+)\s+struct\s*\{\s*(?:gorm\.Model|bun\.BaseModel|ent\.Schema)\b/gm, ([, name], line) => out.offer(line, 'table', name))
  each(text, lines, NAMED, ([, , spec], line) => out.use(line, spec, 'name'))
  each(text, lines, /\bos\.(?:Getenv|LookupEnv)\(\s*"(\w+)"/g, ([, name], line) => out.offer(line, 'setting', name))
  each(text, lines, /\bcobra\.Command\s*\{[^{}]{0,200}?\bUse:\s*"([\w-]+)/g, ([, name], line) => out.offer(line, 'command', name))
}

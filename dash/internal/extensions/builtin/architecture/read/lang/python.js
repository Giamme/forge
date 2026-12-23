// python.js: Python.
import { answers, each, NAMED } from './each.js'

export function python(text, lines, out) {
  // What is imported only for the types stands under `if TYPE_CHECKING:`, further in than the `if`.
  const typed = []
  for (const block of text.matchAll(/^([ \t]*)if\s+(?:typing\.)?TYPE_CHECKING\s*:[^\n]*\n((?:\1[ \t]+[^\n]*\n|[ \t]*\n)*)/gm)) typed.push([block.index, block.index + block[0].length])
  const kindAt = (place) => (typed.some(([from, to]) => place >= from && place < to) ? 'type' : '')
  each(text, lines, /^[ \t]*import[ \t]+([\w.]+(?:[ \t]+as[ \t]+\w+)?(?:[ \t]*,[ \t]*[\w.]+(?:[ \t]+as[ \t]+\w+)?)*)/gm, (match, line) => {
    for (const one of match[1].split(',')) out.use(line, one.trim().split(/\s/)[0], kindAt(match.index))
  })
  each(text, lines, /^[ \t]*from[ \t]+(\.*[\w.]*)[ \t]+import[ \t]+(?:\(([^)]*)\)|((?:[^\n;\\]|\\\n)+))/gm, (match, line) => {
    const names = (match[2] ?? match[3]).split(',').map((name) => name.trim().split(/\s/)[0]).filter((name) => /^\w+$/.test(name))
    if (match[1]) out.use(line, match[1], kindAt(match.index), names)
  })
  each(text, lines, /\bimport_module\(\s*['"]([\w.]+)['"]/g, ([, spec], line) => spec.startsWith('.') || out.use(line, spec, 'late'))
  each(text, lines, /^(?:async\s+)?(?:def|class)\s+(\w+)/gm, ([, name], line) => !name.startsWith('_') && out.name(line, name))
  // A router may stand at an address of its own: router = APIRouter(prefix='/items').
  const stands = new Map([...text.matchAll(/^[ \t]*(\w+)\s*(?::[^=\n]+)?=\s*(?:\w+\.)?(?:APIRouter|Blueprint|Router|Sanic|InferringRouter)\((?:[^()]|\([^()]*\))*?\b(?:url_)?prefix\s*=\s*f?(['"])([^'"\n]*)\2/gm)].map(([, name, , prefix]) => [name, prefix]))
  each(text, lines, /@([\w.]+)\.(get|post|put|patch|delete|route|websocket|api_route)\(\s*r?(['"])(\/?[^'"\n]*)\3([^)]*)/g, ([, router, method, , path, more], line) => {
    const methods = /route$/.test(method) ? (/methods\s*=\s*[[(]([^\])]*)/.exec(more)?.[1].match(/\w+/g) ?? ['GET']) : [method === 'websocket' ? 'WS' : method]
    const at = stands.get(router)
    for (const one of methods) out.offer(line, 'route', at === undefined ? `${one.toUpperCase()} ${path.startsWith('/') ? path : `/${path}`}` : answers(one, at, path))
  })
  if (/(^|\/)urls\.py$/.test(out.path)) each(text, lines, /\b(?:re_)?path\(\s*r?(['"])([^'"\n]*)\1\s*,(?!\s*include\b)/g, ([, , path], line) => out.offer(line, 'route', `ANY /${path.replace(/^\^|\$$/g, '')}`))
  each(text, lines, /\b(?:requests|httpx|client|session|http)\.(get|post|put|patch|delete)\(\s*f?(['"])([^'"\n]*\/[^'"\n]*)\2/g, ([, method, , path], line) => out.call(line, method, path))
  each(text, lines, /__tablename__\s*=\s*['"](\w+)|^class\s+(\w+)\(\s*(?:models\.Model|\w*TimeStampedModel)\b|^class\s+(\w+)\([^)\n]*\btable\s*=\s*True/gm, ([, table, model, other], line) => out.offer(line, 'table', table ?? model ?? other))
  each(text, lines, /\bos\.(?:environ(?:\.get)?\s*[[(]|getenv\()\s*['"](\w+)/g, ([, name], line) => out.offer(line, 'setting', name))
  each(text, lines, /\.add_parser\(\s*(['"])([\w-]+)\1|@\w+\.command\(\s*(?:(?:name\s*=\s*)?(['"])([\w-]+)\3)?[^)\n]*\)\s*(?:@[^\n]*\s*)*(?:async\s+)?def\s+(\w+)/g, (m, line) => out.offer(line, 'command', m[2] ?? m[4] ?? m[5].replaceAll('_', '-')))
  each(text, lines, NAMED, ([, , spec], line) => out.use(line, spec, 'name'))
  each(text, lines, /(['"])((?:[\w.-]+\/)*[\w-]+\.html)\1/g, ([, , spec], line) => out.use(line, spec, 'name'))
}

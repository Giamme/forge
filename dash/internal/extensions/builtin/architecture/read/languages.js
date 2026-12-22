// languages.js: which files are source, in which language, and what the text of one says of the architecture: what
// it uses (its imports), what it is called and defines, and what it offers or needs beyond imports: addresses it
// answers, tables, settings, calls of other programs. All of it is read with patterns, line by line, not with a
// compiler: it takes a repository in any state, in a second, and never runs a thing of it.
//
// factsOf(path, text) answers { lines, uses, says, names, offers }, which depend on nothing but the file, so they are
// kept by the file's content:
//   uses    [line, spec, kind, names]  kind: '' an import, 'type' only its types, 'late' while it runs,
//                                      'name' another file named in a string, 'const' a name only Ruby finds
//   says    [name]                     the package, module or namespace it says it is
//   names   [line, name]               what it defines for others
//   offers  [line, kind, text]         kind: route, call, table, setting, rpc
// and { made } of one a program wrote, { starts } of one that is run by itself.
import { bare, linesOf } from './bare.js'

const MOST = { names: 200, uses: 1500, offers: 300 }

// each runs over every match of a pattern: work(match, line).
function each(text, lines, pattern, work) {
  for (const match of text.matchAll(pattern)) work(match, lines.at(match.index + (match[0].length - match[0].trimStart().length)))
}

const NAMED = /(['"`])((?:[\w.-]+\/)*[\w-]+\.(?:py|sh|bash|rb|pl|ps1))\1/g

// ---- JavaScript and TypeScript, also inside Vue, Svelte and Astro files

const JS = {
  // Without semicolons one statement may stand right before the next, so its words hold no other import.
  from: /(?:^|[;}\s])(import|export)\s+(type\s+)?((?:(?!\b(?:import|export)\s)[\w$\s{},*'"-])*?)\s*\bfrom\s*(['"])([^'"\n]+)\4/g,
  bare: /(?:^|[;}\s])import\s*(['"])([^'"\n]+)\1/g,
  late: /\b(import|require|require\.resolve)\s*\(\s*(['"`])([^'"`\n$]+)\2/g,
  url: /\bnew\s+URL\(\s*(['"])(\.[^'"\n]+)\1\s*,\s*import\.meta\.url/g,
  exports: /^\s*export\s+(?:default\s+)?(?:declare\s+)?(?:abstract\s+)?(?:async\s+)?(?:function\s*\*?|class|const|let|var|interface|type|enum|namespace)\s+([\w$]+)/gm,
  tops: /^(?:async\s+)?(?:function\s*\*?|class)\s+([\w$]+)/gm,
  // A router is known by its name, or by what it is made with in the same file.
  router: /\b(?:const|let|var)\s+([\w$]+)\s*(?::[^=\n]+)?=\s*(?:await\s+)?(?:new\s+)?(?:\w+\.)?(?:Hono|OpenAPIHono|[rR]outer|KoaRouter|[eE]xpress|[fF]astify|Elysia|polka|restana|restify|itty|AutoRouter)\s*(?:<[^>\n]*>)?\(/g,
  route: (names) => new RegExp(`\\b(?:app|router|server|fastify|hono|koa|routes?|\\w+(?:Router|Routes|App|Server)${names.map((name) => `|${name.replace(/\$/g, '\\$')}`).join('')})\\s*\\.\\s*(get|post|put|patch|delete|all)\\s*(?:<[^>\\n]*>)?\\(\\s*(['"\`])(\\/[^'"\`\\n]*)\\2`, 'g'),
  chained: /^[ \t]*\.\s*(get|post|put|patch|delete|all)\s*(?:<[^>\n]*>)?\(\s*(['"`])(\/[^'"`\n]*)\2\s*,/gm,
  call: /\b(?:axios|api|client|http|request|ky|got|\w+(?:Api|Client|Http))\s*\.\s*(get|post|put|patch|delete)\s*(?:<[^>\n]*>)?\(\s*(['"`])([^'"`\n]*\/[^'"`\n]*)\2/g,
  fetch: /\b(?:\$?fetch|axios|request)\s*(?:<[^>\n]*>)?\(\s*(['"`])([^'"`\n]*\/[^'"`\n]*)\1(\s*,(?:(?:(?!\bfetch\b)[^;]){0,160}?\bmethod\s*:\s*['"](\w+)['"])?)?/g,
  table: /\b(?:pgTable|mysqlTable|sqliteTable|\w*[tT]able)\(\s*(['"])([\w.]+)\1\s*,\s*\{|@Entity\(\s*(?:\{\s*name\s*:\s*)?(['"])([\w.]+)\3/g,
  setting: /\b(?:process\.env|import\.meta\.env|Deno\.env\.get|Bun\.env)(?:\.|\(\s*['"]|\[\s*['"])([A-Z][A-Z0-9_]+)/g,
}

// clause lists what an import takes: { a, type b as c } is a and b, a plain name is the default, a star is all of it.
const clause = (words) => {
  const inside = /\{([^}]*)\}/.exec(words)?.[1].split(',').map((name) => name.trim().replace(/^type\s+/, '').split(/\s/)[0]).filter(Boolean) ?? []
  const rest = words.replace(/\{[^}]*\}/, '')
  const all = [...(/\*/.test(rest) ? ['*'] : /[\w$]/.test(rest) ? ['default'] : []), ...inside].slice(0, 40)
  return all.length ? all : undefined
}
const onlyTypes = (words) => {
  const names = /^\{([\s\S]*)\}$/.exec(words.trim())?.[1].split(',').map((name) => name.trim()).filter(Boolean)
  return !!names?.length && names.every((name) => name.startsWith('type '))
}

function script(text, lines, out) {
  each(text, lines, JS.from, ([, , type, words, , spec], line) => out.use(line, spec, type || onlyTypes(words) ? 'type' : '', clause(words)))
  each(text, lines, JS.bare, ([, , spec], line) => out.use(line, spec))
  each(text, lines, JS.late, ([, how, , spec], line) => out.use(line, spec, how === 'import' ? 'late' : ''))
  each(text, lines, JS.url, ([, , spec], line) => out.use(line, spec, 'late'))
  // A file another program runs, named in a string.
  each(text, lines, NAMED, ([, , spec], line) => out.use(line, spec, 'name'))
  each(text, lines, JS.exports, ([, name], line) => out.name(line, name))
  if (!out.names.length) each(text, lines, JS.tops, ([, name], line) => out.name(line, name))
  const routers = [...text.matchAll(JS.router)].map(([, name]) => name)
  for (const pattern of [JS.route(routers), ...(routers.length ? [JS.chained] : [])]) each(text, lines, pattern, ([, method, , path], line) => out.offer(line, 'route', `${method === 'all' ? 'ANY' : method.toUpperCase()} ${path}`))
  each(text, lines, JS.call, ([, method, , path], line) => out.call(line, method, path))
  // What a second argument says of the method may stand somewhere else.
  each(text, lines, JS.fetch, ([, , path, more, method], line) => out.call(line, method ?? (more ? 'any' : 'get'), path))
  each(text, lines, JS.table, (m, line) => out.offer(line, 'table', m[2] ?? m[4]))
  each(text, lines, JS.setting, ([, name], line) => out.offer(line, 'setting', name))
}

// A page made of markup and scripts: the scripts are read, and what the markup loads.
function page(text, lines, out) {
  each(text, lines, /<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi, ([, spec], line) => out.use(line, spec))
  each(text, lines, /<link\b[^>]*\bhref\s*=\s*["']([^"']+\.css)["']/gi, ([, spec], line) => out.use(line, spec))
}
const component = (text, lines, out) => {
  script(text, lines, out)
  page(text, lines, out)
}

// ---- Python

function python(text, lines, out) {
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
  each(text, lines, /@[\w.]+\.(get|post|put|patch|delete|route|websocket)\(\s*r?(['"])(\/?[^'"\n]*)\2([^)]*)/g, ([, method, , path, more], line) => {
    const methods = method === 'route' ? (/methods\s*=\s*[[(]([^\])]*)/.exec(more)?.[1].match(/\w+/g) ?? ['GET']) : [method]
    for (const one of methods) out.offer(line, 'route', `${one === 'websocket' ? 'WS' : one.toUpperCase()} ${path.startsWith('/') ? path : `/${path}`}`)
  })
  if (/(^|\/)urls\.py$/.test(out.path)) each(text, lines, /\b(?:re_)?path\(\s*r?(['"])([^'"\n]*)\1\s*,/g, ([, , path], line) => out.offer(line, 'route', `ANY /${path.replace(/^\^|\$$/g, '')}`))
  each(text, lines, /\b(?:requests|httpx|client|session|http)\.(get|post|put|patch|delete)\(\s*f?(['"])([^'"\n]*\/[^'"\n]*)\2/g, ([, method, , path], line) => out.call(line, method, path))
  each(text, lines, /__tablename__\s*=\s*['"](\w+)|^class\s+(\w+)\(\s*(?:models\.Model|\w*TimeStampedModel)\b/gm, ([, table, model], line) => out.offer(line, 'table', table ?? model))
  each(text, lines, /\bos\.(?:environ(?:\.get)?\s*[[(]|getenv\()\s*['"](\w+)/g, ([, name], line) => out.offer(line, 'setting', name))
  each(text, lines, NAMED, ([, , spec], line) => out.use(line, spec, 'name'))
}

// ---- Go

function go(text, lines, out) {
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
  each(text, lines, /\.(?:HandleFunc|Handle|Get|Post|Put|Patch|Delete|GET|POST|PUT|PATCH|DELETE)\(\s*"((?:[A-Z]+ )?\/[^"\n]*)"\s*,/g, (match, line) => {
    const verb = /^\.(\w+)/.exec(match[0])[1]
    out.offer(line, 'route', /^[A-Z]+ /.test(match[1]) ? match[1] : `${/^Handle/.test(verb) ? 'ANY' : verb.toUpperCase()} ${match[1]}`)
  })
  each(text, lines, NAMED, ([, , spec], line) => out.use(line, spec, 'name'))
  each(text, lines, /\bos\.(?:Getenv|LookupEnv)\(\s*"(\w+)"/g, ([, name], line) => out.offer(line, 'setting', name))
}

// ---- Rust: a use names a tree of paths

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

function rust(text, lines, out) {
  each(text, lines, /^[ \t]*(?:pub(?:\([^)]*\))?\s+)?use\s+([^;]+);/gm, ([, tree], line) => {
    for (const path of paths(tree)) out.use(line, path)
  })
  each(text, lines, /^[ \t]*extern\s+crate\s+(\w+)/gm, ([, name], line) => out.use(line, name))
  each(text, lines, /(?<!use\s+)(?<!\w|:)((?:crate|super)::(?:\w+::)*\w+)/g, ([, path], line) => out.use(line, path))
  each(text, lines, /^[ \t]*pub\s+(?:async\s+)?(?:const\s+)?(?:unsafe\s+)?(?:fn|struct|enum|trait|type|const|static)\s+(\w+)/gm, ([, name], line) => out.name(line, name))
  each(text, lines, /\.route\(\s*"([^"\n]+)"\s*,\s*(?:\w+::)*(get|post|put|patch|delete)\b/g, ([, path, method], line) => out.offer(line, 'route', `${method.toUpperCase()} ${path}`))
  each(text, lines, /#\[(get|post|put|patch|delete)\(\s*"([^"\n]+)"/g, ([, method, path], line) => out.offer(line, 'route', `${method.toUpperCase()} ${path}`))
  each(text, lines, /\benv(?:::var(?:_os)?|!)\(\s*"(\w+)"/g, ([, name], line) => out.offer(line, 'setting', name))
}

// ---- Java, Kotlin, Scala and Groovy

function jvm(text, lines, out) {
  each(text, lines, /^\s*package\s+([\w.]+)/gm, ([, name]) => out.says.length || out.says.push(name))
  each(text, lines, /^[ \t]*import\s+(static\s+)?(\w+(?:\.(?!_\b)\w+)*)(\.\*|\._|\.\{([^}]*)\})?/gm, ([, fixed, name, many, inside], line) => {
    if (inside) for (const one of inside.split(',')) out.use(line, `${name}.${one.trim().split(/\s/)[0]}`)
    else out.use(line, fixed && !many ? name.replace(/\.\w+$/, '') : many ? `${name}.*` : name)
  })
  each(text, lines, /^[ \t]*(?:(?:public|open|data|sealed|abstract|final|case|internal)\s+)*(?:class|interface|enum(?:\s+class)?|record|object|trait)\s+(\w+)/gm, ([, name], line) => out.name(line, name))
  const all = /@RequestMapping\(\s*(?:(?:value|path)\s*=\s*)?\{?\s*"([^"\n]*)"[^)]*\)\s*(?:@\w+(?:\([^)]*\))?\s*)*(?:public\s+|open\s+)*class/.exec(text)?.[1] ?? ''
  each(text, lines, /@(Get|Post|Put|Patch|Delete)Mapping(?:\(\s*(?:(?:value|path)\s*=\s*)?\{?\s*(?:"([^"\n]*)")?)?/g, ([, method, path = ''], line) => out.offer(line, 'route', `${method.toUpperCase()} ${`/${all}/${path}`.replace(/\/{2,}/g, '/').replace(/(.)\/$/, '$1')}`))
  each(text, lines, /@Table\(\s*(?:name\s*=\s*)?"(\w+)"/g, ([, name], line) => out.offer(line, 'table', name))
  each(text, lines, /\bgetenv\(\s*"(\w+)"/g, ([, name], line) => out.offer(line, 'setting', name))
}

// ---- C#

function csharp(text, lines, out) {
  each(text, lines, /^\s*namespace\s+([\w.]+)/gm, ([, name]) => out.says.includes(name) || out.says.push(name))
  each(text, lines, /^[ \t]*(?:global\s+)?using\s+(static\s+)?(?:\w+\s*=\s*)?([\w.]+)\s*;/gm, ([, fixed, name], line) => out.use(line, fixed ? name.replace(/\.\w+$/, '') : name))
  each(text, lines, /^[ \t]*(?:public|internal)\s+(?:(?:static|sealed|abstract|partial|readonly)\s+)*(?:class|interface|enum|record(?:\s+struct)?|struct)\s+(\w+)/gm, ([, name], line) => out.name(line, name))
  const all = /\[Route\(\s*"([^"\n]*)"/.exec(text)?.[1].replace('[controller]', (/class\s+(\w+)Controller/.exec(text)?.[1] ?? '').toLowerCase()) ?? ''
  each(text, lines, /\[Http(Get|Post|Put|Patch|Delete)(?:\(\s*"([^"\n]*)")?/g, ([, method, path = ''], line) => out.offer(line, 'route', `${method.toUpperCase()} ${`/${path.startsWith('/') ? '' : `${all}/`}${path}`.replace(/\/{2,}/g, '/').replace(/(.)\/$/, '$1')}`))
  each(text, lines, /\.Map(Get|Post|Put|Patch|Delete)\(\s*"([^"\n]+)"/g, ([, method, path], line) => out.offer(line, 'route', `${method.toUpperCase()} ${path.startsWith('/') ? path : `/${path}`}`))
  each(text, lines, /\bGetEnvironmentVariable\(\s*"(\w+)"/g, ([, name], line) => out.offer(line, 'setting', name))
}

// ---- PHP, Ruby, Elixir

function php(text, lines, out) {
  each(text, lines, /^\s*namespace\s+([\w\\]+)\s*[;{]/gm, ([, name]) => out.says.length || out.says.push(name))
  each(text, lines, /^[ \t]*use\s+(?:function\s+|const\s+)?([\w\\]+(?:\s+as\s+\w+)?(?:\s*,\s*[\w\\]+(?:\s+as\s+\w+)?)*|[\w\\]+\\\{[^}]*\})\s*;/gm, ([, tree], line) => {
    const [, head, inside] = /^([\w\\]+\\)\{([^}]*)\}/.exec(tree) ?? [null, '', tree]
    for (const one of inside.split(',')) if (one.trim()) out.use(line, head + one.trim().split(/\s/)[0].replace(/^\\/, ''))
  })
  each(text, lines, /\b(?:require|include)(?:_once)?\s*\(?\s*(?:__DIR__\s*\.\s*)?(['"])([^'"\n]+\.php)\1/g, ([, , spec], line) => out.use(line, `./${spec.replace(/^\.?\//, '')}`))
  each(text, lines, /^\s*(?:(?:abstract|final|readonly)\s+)*(?:class|interface|trait|enum)\s+(\w+)/gm, ([, name], line) => out.name(line, name))
  each(text, lines, /\bRoute::(get|post|put|patch|delete|any)\(\s*(['"])([^'"\n]*)\2/g, ([, method, , path], line) => out.offer(line, 'route', `${method.toUpperCase()} ${path.startsWith('/') ? path : `/${path}`}`))
  each(text, lines, /\bSchema::create\(\s*['"](\w+)/g, ([, name], line) => out.offer(line, 'table', name))
  each(text, lines, /\b(?:getenv|env)\(\s*['"]([A-Z]\w+)/g, ([, name], line) => out.offer(line, 'setting', name))
}

function ruby(text, lines, out) {
  each(text, lines, /^\s*require_relative\s+['"]([^'"\n]+)/gm, ([, spec], line) => out.use(line, `./${spec}`))
  each(text, lines, /^\s*(?:require|load)\s+['"]([^'"\n]+)/gm, ([, spec], line) => out.use(line, spec))
  const own = new Set()
  each(text, lines, /^\s*(?:class|module)\s+([A-Z][\w:]*)/gm, ([, name], line) => {
    own.add(name)
    out.name(line, name)
  })
  // Rails loads a file by the names in it, with no word of it in the code.
  const seen = new Set()
  each(text, lines, /(?<![\w:.'"/])([A-Z]\w*(?:::[A-Z]\w*)*)/g, ([, name], line) => {
    if (own.has(name) || seen.has(name) || seen.size > 120 || /^[A-Z0-9_]+$/.test(name)) return
    seen.add(name)
    out.use(line, name, 'const')
  })
  if (/routes(\/.*)?\.rb$/.test(out.path)) {
    each(text, lines, /^\s*(get|post|put|patch|delete)\s+['"]([^'"\n]+)/gm, ([, method, path], line) => out.offer(line, 'route', `${method.toUpperCase()} ${path.startsWith('/') ? path : `/${path}`}`))
    each(text, lines, /^\s*resources?\s+:(\w+)/gm, ([, name], line) => out.offer(line, 'route', `ANY /${name}`))
  }
  each(text, lines, /\bcreate_table\s+[:"'](\w+)/g, ([, name], line) => out.offer(line, 'table', name))
  each(text, lines, /\bENV(?:\.fetch\(|\[)\s*['"](\w+)/g, ([, name], line) => out.offer(line, 'setting', name))
}

function elixir(text, lines, out) {
  each(text, lines, /^\s*defmodule\s+([\w.]+)/gm, ([, name], line) => {
    out.says.push(name)
    out.name(line, name)
  })
  each(text, lines, /^\s*(?:alias|import|use|require)\s+([A-Z][\w.]*?)(?:\.\{([^}]*)\}|(?![\w.]))/gm, ([, name, inside], line) => {
    if (inside) for (const one of inside.split(',')) out.use(line, `${name}.${one.trim()}`)
    else out.use(line, name)
  })
}

// ---- the rest: what each of them says of another file is one pattern, or two

const list = (pattern, more = () => {}) => (text, lines, out) => {
  each(text, lines, pattern, (match, line) => out.use(line, match.slice(1).find((part) => part !== undefined)))
  more(text, lines, out)
}

const c = list(/^[ \t]*#[ \t]*(?:include|import)[ \t]*(?:"([^"\n]+)"|<([^>\n]+)>)/gm)
const swift = list(/^[ \t]*(?:@\w+\s+)*import\s+(?:(?:class|struct|enum|protocol|func|var|let|typealias)\s+)?(\w+)/gm, (text, lines, out) =>
  each(text, lines, /^[ \t]*(?:public|open)\s+(?:final\s+)?(?:class|struct|enum|protocol|actor|func)\s+(\w+)/gm, ([, name], line) => out.name(line, name)))
const dart = list(/^[ \t]*(?:import|export|part)\s+['"]([^'"\n]+)/gm, (text, lines, out) =>
  each(text, lines, /^(?:abstract\s+)?(?:class|enum|mixin|extension)\s+(\w+)/gm, ([, name], line) => !name.startsWith('_') && out.name(line, name)))
const lua = list(/\brequire\s*\(?\s*['"]([^'"\n]+)/g)
const zig = list(/@import\(\s*"([^"\n]+)"/g)
const haskell = list(/^import\s+(?:qualified\s+)?([A-Z][\w.]*)/gm, (text, lines, out) => each(text, lines, /^module\s+([\w.]+)/gm, ([, name]) => out.says.push(name)))
const perl = list(/^\s*(?:use|require)\s+([A-Z][\w:]*)/gm, (text, lines, out) => each(text, lines, /^\s*package\s+([\w:]+)/gm, ([, name]) => out.says.push(name)))
const css = list(/@(?:import|use|forward)\s+(?:url\(\s*)?['"]?([^'")\s;]+)/g)
const proto = list(/^\s*import\s+(?:public\s+|weak\s+)?"([^"\n]+)"/gm, (text, lines, out) => {
  let service = ''
  each(text, lines, /\bservice\s+(\w+)|\brpc\s+(\w+)/g, ([, name, method], line) => {
    if (name) service = name
    else out.offer(line, 'rpc', `${service}.${method}`)
  })
})
const terraform = list(/^\s*source\s*=\s*"(\.[^"\n]*)"/gm)
const graphql = list(/^#\s*import\s+(?:.*?from\s+)?["']([^"'\n]+)/gm)

function shell(text, lines, out) {
  each(text, lines, /(?:^|[;&|({\s])(?:source|\.)[ \t]+(?:"([^"\n]+)"|'([^'\n]+)'|([^\s"';&|)]+))/gm, (match, line) => {
    const spec = match[1] ?? match[2] ?? match[3]
    if (/[\w)}]\.?\w*$/.test(spec)) out.use(line, spec)
  })
  each(text, lines, /((?:[\w.${}@-]+\/)*[\w-]+\.(?:sh|bash|py|mjs|cjs|js|rb|pl|ps1))(?![\w.-])/g, ([, spec], line) => out.use(line, spec, 'name'))
}

function sql(text, lines, out) {
  each(text, lines, /\bcreate\s+table\s+(?:if\s+not\s+exists\s+)?["'`[]?([\w.]+)/gi, ([, name], line) => out.offer(line, 'table', name.replace(/^(public|dbo)\./i, '')))
}
function prisma(text, lines, out) {
  each(text, lines, /^\s*model\s+(\w+)\s*\{/gm, ([, name], line) => out.offer(line, 'table', name))
}

// ---- the languages: their name, the ends of their files, how their comments look, and what reads them

export const LANGUAGES = {
  ts: { title: 'TypeScript', ends: 'ts tsx mts cts', comments: 'slashes', read: script },
  js: { title: 'JavaScript', ends: 'js jsx mjs cjs', comments: 'slashes', read: script },
  vue: { title: 'Vue', ends: 'vue', comments: 'slashes', read: component },
  svelte: { title: 'Svelte', ends: 'svelte', comments: 'slashes', read: component },
  astro: { title: 'Astro', ends: 'astro', comments: 'slashes', read: component },
  py: { title: 'Python', ends: 'py pyi', comments: 'hash', read: python },
  go: { title: 'Go', ends: 'go', comments: 'slashes', read: go },
  rs: { title: 'Rust', ends: 'rs', comments: 'slashes', read: rust },
  java: { title: 'Java', ends: 'java', comments: 'slashes', read: jvm },
  kt: { title: 'Kotlin', ends: 'kt kts', comments: 'slashes', read: jvm },
  scala: { title: 'Scala', ends: 'scala', comments: 'slashes', read: jvm },
  groovy: { title: 'Groovy', ends: 'groovy', comments: 'slashes', read: jvm },
  cs: { title: 'C#', ends: 'cs', comments: 'slashes', read: csharp },
  php: { title: 'PHP', ends: 'php', comments: 'mixed', read: php },
  rb: { title: 'Ruby', ends: 'rb rake', comments: 'hash', read: ruby },
  ex: { title: 'Elixir', ends: 'ex exs', comments: 'hash', read: elixir },
  c: { title: 'C', ends: 'c h', comments: 'slashes', read: c },
  cpp: { title: 'C++', ends: 'cc cpp cxx hh hpp hxx ipp inl', comments: 'slashes', read: c },
  objc: { title: 'Objective-C', ends: 'm mm', comments: 'slashes', read: c },
  swift: { title: 'Swift', ends: 'swift', comments: 'slashes', read: swift },
  dart: { title: 'Dart', ends: 'dart', comments: 'slashes', read: dart },
  lua: { title: 'Lua', ends: 'lua', comments: 'dashes', read: lua },
  zig: { title: 'Zig', ends: 'zig', comments: 'slashes', read: zig },
  hs: { title: 'Haskell', ends: 'hs', comments: 'dashes', read: haskell },
  pl: { title: 'Perl', ends: 'pl pm', comments: 'hash', read: perl },
  sh: { title: 'Shell', ends: 'sh bash zsh', comments: 'shell', read: shell },
  css: { title: 'CSS', ends: 'css scss sass less', comments: 'slashes', read: css },
  html: { title: 'HTML', ends: 'html htm', comments: 'markup', read: page },
  sql: { title: 'SQL', ends: 'sql', comments: 'dashes', read: sql },
  prisma: { title: 'Prisma', ends: 'prisma', comments: 'slashes', read: prisma },
  proto: { title: 'Protocol Buffers', ends: 'proto', comments: 'slashes', read: proto },
  graphql: { title: 'GraphQL', ends: 'graphql gql', read: graphql },
  tf: { title: 'Terraform', ends: 'tf', comments: 'hash', read: terraform },
}

const BY_END = new Map(Object.entries(LANGUAGES).flatMap(([id, { ends }]) => ends.split(' ').map((end) => [end, id])))

// languageOf is a file's language by its name; null for one that is not source.
export function languageOf(path) {
  const name = path.slice(path.lastIndexOf('/') + 1)
  const dot = name.lastIndexOf('.')
  return dot > 0 ? (BY_END.get(name.slice(dot + 1).toLowerCase()) ?? null) : null
}

// ---- files that are not the project's own architecture, or stand beside it

const THEIRS = /(^|\/)(node_modules|bower_components|jspm_packages|vendor|vendored|third_party|third-party|external|Pods|Carthage|\.yarn|site-packages|dist|build|out|target|coverage|__pycache__|\.next|\.nuxt|generated|gen)\//
const MADE = /(\.min\.(js|css)|[-.]bundle\.js|\.pb\.(go|cc|h)|_pb2(_grpc)?\.pyi?|\.g\.dart|\.freezed\.dart|\.designer\.cs|\.generated\.\w+|_generated\.\w+|\.gen\.\w+|\.d\.ts)$/i
const TEST = /(^|\/)(tests?|__tests__|specs?|e2e|testing|testdata|fixtures?|__fixtures__|__mocks__|mocks?|cypress|playwright|androidTest)\/|[._-](test|tests|spec|specs|stories|cy)\.\w+$|_test\.(go|py|rb|exs|dart|cc|cpp|c)$|(^|\/)test_[^/]*\.py$|(^|\/)conftest\.py$|[a-z](Test|Tests|Spec|IT)\.(java|kt|scala|groovy|cs|swift|php)$/

export const isTheirs = (path) => THEIRS.test(path) || MADE.test(path)
export const isTest = (path) => TEST.test(path)

// isMade says whether a file's first lines tell that a program wrote it, or packed many files into it.
export const isMade = (text) =>
  (/(@generated|code generated by|do not edit|auto-?generated)/i.test(text.slice(0, 600)) && /^\s*(\/\/|\/\*|#|--|<!--|\*|"""|;)/.test(text)) ||
  /webpackBootstrap|__webpack_require__|function \w\(\w,\s*\w,\s*\w\)\s*\{\s*function \w\(\w,\s*\w\)/.test(text.slice(0, 3000))

// ---- the facts

// startsItself says whether a file is made to be run: a script, or a Python module that is one too.
const startsItself = (text) => /^#![^[]/.test(text) || /^if\s+__name__\s*==\s*['"]__main__['"]/m.test(text)

export function factsOf(path, text) {
  const language = LANGUAGES[languageOf(path)]
  const lines = linesOf(text)
  const out = {
    path,
    uses: [],
    says: [],
    names: [],
    offers: [],
    use(line, spec, kind = '', names = undefined) {
      const said = spec?.trim()
      if (said && said.length < 300 && this.uses.length < MOST.uses) this.uses.push(names ? [line, said, kind, names] : kind ? [line, said, kind] : [line, said])
    },
    name(line, name) {
      if (this.names.length < MOST.names) this.names.push([line, name])
    },
    offer(line, kind, words) {
      if (this.offers.length < MOST.offers && words.length < 200) this.offers.push([line, kind, words])
    },
    call(line, method, address) {
      this.offer(line, 'call', `${method.toUpperCase()} ${address}`)
    },
  }
  if (language) language.read(bare(text, language.comments), lines, out)
  const facts = { lines: lines.count, uses: tidy(out.uses), says: out.says, names: out.names, offers: tidy(out.offers) }
  if (isMade(text)) facts.made = true
  if (startsItself(text)) facts.starts = true
  return facts
}

// tidy keeps the first of what a file says twice, in the order of its lines.
function tidy(all) {
  const seen = new Set()
  return all
    .sort((a, b) => a[0] - b[0])
    .filter(([, ...rest]) => {
      const key = JSON.stringify(rest)
      return !seen.has(key) && seen.add(key)
    })
}

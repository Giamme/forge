// script.js: JavaScript and TypeScript, also inside Vue, Svelte and Astro files, and pages made of markup.
import { address, answers, each, NAMED } from './each.js'

const ANSWERS = /\.\s*(?:get|post|put|patch|delete|all)\s*[<(]/
const JS = {
  // Without semicolons one statement may stand right before the next, so its words hold no other import.
  from: /(?:^|[;}\s])(import|export)\s+(type\s+)?((?:(?!\b(?:import|export)\s)[\w$\s{},*'"-])*?)\s*\bfrom\s*(['"])([^'"\n]+)\4/g,
  bare: /(?:^|[;}\s])import\s*(['"])([^'"\n]+)\1/g,
  late: /\b(import|require|require\.resolve)\s*\(\s*(['"`])([^'"`\n$]+)\2/g,
  url: /\bnew\s+URL\(\s*(['"])(\.[^'"\n]+)\1\s*,\s*import\.meta\.url/g,
  // The word itself is quickly found; then it is seen whether it begins its line.
  exports: /export(?<=^[^\S\n]*export)\s+(?:default\s+)?(?:declare\s+)?(?:abstract\s+)?(?:async\s+)?(?:function\s*\*?|class|const|let|var|interface|type|enum|namespace)\s+([\w$]+)/gm,
  listed: /export(?<=^[^\S\n]*export)\s*\{([^}]*)\}(?!\s*from\b)/gm,
  tops: /^(?:async\s+)?(?:function\s*\*?|class)\s+([\w$]+)/gm,
  // A router is known by its name, or by what it is made with in the same file.
  router: /\b(?:const|let|var)\s+([\w$]+)\s*(?::[^=\n]+)?=\s*(?:await\s+)?(?:new\s+)?(?:\w+\.)?(?:Hono|OpenAPIHono|[rR]outer|KoaRouter|[eE]xpress|[fF]astify|Elysia|polka|restana|restify|itty|AutoRouter)\s*(?:<[^>\n]*>)?\(/g,
  route: (names) => new RegExp(`\\b(?:app|router|server|fastify|hono|koa|routes?|\\w+(?:Router|Routes|App|Server)${names.map((name) => `|${name.replace(/\$/g, '\\$')}`).join('')})\\s*\\.\\s*(get|post|put|patch|delete|all)\\s*(?:<[^>\\n]*>)?\\(\\s*(['"\`])(\\/[^'"\`\\n]*)\\2`, 'g'),
  chained: /^[ \t]*\.\s*(get|post|put|patch|delete|all)\s*(?:<[^>\n]*>)?\(\s*(['"`])(\/[^'"`\n]*)\2\s*,/gm,
  // NestJS and its like: a class stands at an address, its methods answer under it.
  stands: /@(?:Controller|JsonController|Route)\(\s*(?:\{[^}]*?\bpath\s*:\s*)?(?:(['"`])([^'"`\n]*)\1)?/g,
  answers: /@(Get|Post|Put|Patch|Delete|All|Sse|MessagePattern|EventPattern)\(\s*(?:(['"`])([^'"`\n]*)\2)?/g,
  // What a person opens: the routes of React Router, Vue Router, Angular and TanStack Router.
  opened: /<Route\b[^>\n]*?\bpath\s*=\s*\{?\s*(['"])([^'"\n]*)\1|\{\s*path\s*:\s*(['"])([^'"\n]*)\3\s*,[^{}]{0,200}?\b(?:component|element|loadComponent|loadChildren|lazy|Component)\b|\bcreate(?:Lazy)?FileRoute\(\s*(['"])([^'"\n]*)\5/g,
  table: /\b(?:pgTable|mysqlTable|sqliteTable)\(\s*(['"])([\w.]+)\1|[tT]able\(\s*(['"])([\w.]+)\3\s*,\s*\{|@(?:Entity|Table)\(\s*(?:\{\s*(?:name|tableName)\s*:\s*)?(['"])([\w.]+)\5|\bmongoose\.model(?:<[^>\n]*>)?\(\s*(['"])(\w+)\7/g,
  setting: /\b(?:process\.env|import\.meta\.env|Deno\.env\.get|Bun\.env)(?:\.|\(\s*['"]|\[\s*['"])([A-Z][A-Z0-9_]+)/g,
  command: /\.command\(\s*(['"`])([a-z][\w:-]*)(?=[\s'"`<[])/g,
  procedure: /\b(\w+)\s*:\s*\w*[pP]rocedure\b(?:\s*\.\s*\w+\((?:[^()]|\([^()]*\))*\))*?\s*\.\s*(query|mutation|subscription)\(/g,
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

// asked hears what each import takes, as it is written.
export function script(text, lines, out, asked = []) {
  each(text, lines, JS.from, ([, , type, words, , spec], line) => {
    asked.push(words)
    out.use(line, spec, type || onlyTypes(words) ? 'type' : '', clause(words))
  })
  each(text, lines, JS.bare, ([, , spec], line) => out.use(line, spec))
  each(text, lines, JS.late, ([, how, , spec], line) => out.use(line, spec, how === 'import' ? 'late' : ''))
  each(text, lines, JS.url, ([, , spec], line) => out.use(line, spec, 'late'))
  each(text, lines, NAMED, ([, , spec], line) => out.use(line, spec, 'name'))
  each(text, lines, JS.exports, ([, name], line) => out.name(line, name))
  each(text, lines, JS.listed, ([, names], line) => {
    for (const one of names.split(',')) {
      const name = one.trim().replace(/^type\s+/, '').split(/\s+as\s+/).pop()
      if (/^[\w$]+$/.test(name) && name !== 'default') out.name(line, name)
    }
  })
  if (!out.names.length) each(text, lines, JS.tops, ([, name], line) => out.name(line, name))
  const routers = [...text.matchAll(JS.router)].map(([, name]) => name)
  for (const pattern of [JS.route(routers), ...(routers.length ? [JS.chained] : [])]) each(text, lines, pattern, ([, method, , path], line) => out.offer(line, 'route', `${method === 'all' ? 'ANY' : method.toUpperCase()} ${path}`), ANSWERS)
  const stands = [...text.matchAll(JS.stands)]
  if (stands.length) {
    each(text, lines, JS.answers, (match, line) => {
      const at = stands.findLast((one) => one.index < match.index)?.[2] ?? ''
      const [, verb, , path = ''] = match
      if (/Pattern$/.test(verb)) out.offer(line, 'rpc', path)
      else out.offer(line, 'route', answers(verb === 'Sse' ? 'get' : verb, at, path))
    })
  }
  each(text, lines, JS.opened, (m, line) => {
    const path = m[2] ?? m[4] ?? m[6]
    // TanStack Router names a layout with a mark before it, and that is not in the address.
    if (path !== '*' && path !== '**') out.offer(line, 'page', address(m[6] === undefined ? path : path.replace(/(^|\/)(_\w+|\(\w+\))(?=\/|$)/g, '')))
  })
  each(text, lines, JS.table, (m, line) => out.offer(line, 'table', m[2] ?? m[4] ?? m[6] ?? m[8]))
  each(text, lines, JS.setting, ([, name], line) => out.offer(line, 'setting', name))
  each(text, lines, JS.command, ([, , name], line) => out.offer(line, 'command', name))
  each(text, lines, JS.procedure, ([, name], line) => out.offer(line, 'rpc', name), /rocedure\b/)
}

// Nuxt brings what a project has to its files without an import: components by their tags, <StatusCard> or <status-card>,
// and functions and values by their names. unasked lists what a file names so and neither imports nor makes itself.
const TAG = /<(?:([A-Z]\w*)|([a-z]\w*(?:-\w+)+))(?=[\s/>])/g
const CALLED = /(?<![\w$.#@])([a-z_$][\w$]*)(?:\s*(?:<[^<>()\n]*(?:<[^<>()\n]*>[^<>()\n]*)*>)?\(|\??\.value\b)/g
const MADE = /\b(?:const|let|var|function\s*\*?|class)\s+([\w$]+)|\b(?:const|let|var)\s*[{[]([^}\]=]*)[}\]]/g
// Those everybody calls: the words of the language and of Vue.
const COMMON = /^(?:if|for|while|switch|catch|return|await|typeof|function|super|import|require|parse(?:Int|Float)|(?:set|clear)(?:Timeout|Interval)|structuredClone|fetch|define(?:Props|Emits|Expose|Model|Slots|Options)|withDefaults|ref|shallowRef|toRefs?|unref|computed|reactive|readonly|watch(?:Effect)?|nextTick|on(?:Before)?(?:Mount|Unmount|Update)(?:ed)?|provide|inject|h)$/
// A script that calls one of these and does not say from where is brought them.
const BRINGS = /(?<![\w$.])(define(?:Nuxt\w+|(?:Cached)?EventHandler|Store|PageMeta)|use(?:NuxtApp|RuntimeConfig|State|Fetch|LazyFetch|AsyncData|Route|Router|Head)|navigateTo|\$fetch|ref|shallowRef|computed|reactive)\s*(?:<[^()\n]*>)?\(/g
const large = (name) => name.split('-').map((part) => part.slice(0, 1).toUpperCase() + part.slice(1)).join('')
function unasked(text, lines, out, { asked, vue = false }) {
  const calls = vue ? [] : [...text.matchAll(BRINGS)]
  if (!vue && !calls.length) return
  const own = new Set()
  const add = (list) => list.split(',').forEach((one) => own.add(/([\w$]+)\s*$/.exec(one)?.[1]))
  for (const words of asked) add(words.replace(/[{}]/g, ','))
  if (!vue && !calls.some(([, name]) => !own.has(name))) return
  for (const [, name, list] of text.matchAll(MADE)) add(name ?? list.replace(/\s*=[^,]*/g, ''))
  const word = (name, line) => own.has(name) || COMMON.test(name) || out.word(line, name)
  if (vue) each(text, lines, TAG, ([, name, small], line) => word(name ?? large(small), line))
  each(text, lines, CALLED, ([, name], line) => word(name, line))
}

// A page made of markup and scripts: the scripts are read, and what the markup loads.
export function page(text, lines, out) {
  each(text, lines, /<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi, ([, spec], line) => out.use(line, spec))
  each(text, lines, /<link\b[^>]*\bhref\s*=\s*["']([^"']+\.css)["']/gi, ([, spec], line) => out.use(line, spec))
  // A template is filled into another by its name: of Django and Jinja, or of Thymeleaf.
  each(text, lines, /\{%-?\s*(?:extends|include|import|from)\s+["']([\w./-]+)["']|~\{\s*([\w/-]+)\s*::/g, ([, whole, bare], line) => out.use(line, whole ?? `${bare}.html`, 'name'))
}
export const component = (text, lines, out, asked = []) => {
  script(text, lines, out, asked)
  page(text, lines, out)
}
export const vue = (text, lines, out) => {
  const asked = []
  component(text, lines, out, asked)
  unasked(text, lines, out, { asked, vue: true })
}
export const js = (text, lines, out) => {
  const asked = []
  script(text, lines, out, asked)
  unasked(text, lines, out, { asked })
}

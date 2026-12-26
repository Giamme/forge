// languages.js: which files are source, in which language, and what the text of one says of the architecture: what
// it uses (its imports), what it is called and defines, and what it offers or needs beyond imports: addresses it
// answers, pages it shows, tables, settings, calls of other programs. All of it is read with patterns, line by line,
// not with a compiler: it takes a repository in any state, in a second, and never runs a thing of it. What to look for
// in each language stands in lang/.
//
// factsOf(path, text) answers { lines, uses, says, names, offers }, which depend on nothing but the file, so they are
// kept by the file's content:
//   uses    [line, spec, kind, names]  kind: '' an import, 'type' only its types, 'late' while it runs, 'name' another
//                                      file named in a string, 'global' one for all files of a C# project, 'const' a
//                                      name only Ruby finds, after the modules around it: 'Admin BaseController',
//                                      'Shop Status|Statuse'; 'by' what answers an address, by its name alone; 'view'
//                                      a template by its name among the views (lang/views.js)
//   says    [name]                     the package, module or namespace it says it is; of Ruby all it defines, whole
//   names   [line, name]               what it defines for others
//   offers  [line, kind, text]         kind: route, page, rpc, command, start, call, table, data, setting, send, take
// and { made } of one a program wrote, 'door' where it only passes on what others give, { starts } of one that is run by
// itself, { words } of a language whose files know each other's types with no import: 'Order 12 Cart 14', each word that
// may name one and its first line, { types, gives } of Go: what its types have (lang/go.js).
import { bare, linesOf } from './bare.js'
import { csharp } from './lang/csharp.js'
import { clients } from './lang/clients.js'
import { messages, tables } from './lang/data.js'
import { go } from './lang/go.js'
import { jvm } from './lang/jvm.js'
import { php } from './lang/php.js'
import { python } from './lang/python.js'
import { c, css, dart, elixir, graphql, haskell, lua, perl, prisma, proto, shell, sql, swift, terraform, zig } from './lang/rest.js'
import { ruby } from './lang/ruby.js'
import { rust } from './lang/rust.js'
import { component, js, page, vue } from './lang/script.js'
import { starts } from './lang/starts.js'
import { blade, ejs, erb, haml, handlebars, jsp, pug, views } from './lang/views.js'
import { isMade, isPacked } from './made.js'

const MOST = { names: 800, uses: 1500, offers: 900, words: 2000 }

// ---- the languages: their name, the ends of their files, how their comments look, and what reads them

const both = (one, other) => (...all) => {
  one(...all)
  other(...all)
}
export const LANGUAGES = {
  ts: { title: 'TypeScript', ends: 'ts tsx mts cts', comments: 'slashes', read: js },
  js: { title: 'JavaScript', ends: 'js jsx mjs cjs', comments: 'slashes', read: js },
  vue: { title: 'Vue', ends: 'vue', comments: 'slashes', read: vue },
  svelte: { title: 'Svelte', ends: 'svelte', comments: 'slashes', read: component },
  astro: { title: 'Astro', ends: 'astro', comments: 'slashes', read: component },
  py: { title: 'Python', ends: 'py pyi', comments: 'hash', read: python },
  go: { title: 'Go', ends: 'go', comments: 'go', read: go },
  rs: { title: 'Rust', ends: 'rs', comments: 'rust', read: rust },
  java: { title: 'Java', ends: 'java', comments: 'blocks', read: jvm },
  kt: { title: 'Kotlin', ends: 'kt kts', comments: 'blocks', read: jvm },
  scala: { title: 'Scala', ends: 'scala', comments: 'blocks', read: jvm },
  groovy: { title: 'Groovy', ends: 'groovy', comments: 'blocks', read: jvm },
  cs: { title: 'C#', ends: 'cs', comments: 'blocks', read: csharp },
  razor: { title: 'Razor', ends: 'razor cshtml', comments: 'markup', read: csharp },
  php: { title: 'PHP', ends: 'php', comments: 'mixed', read: php },
  rb: { title: 'Ruby', ends: 'rb rake jbuilder', comments: 'hash', read: ruby },
  ex: { title: 'Elixir', ends: 'ex exs', comments: 'hash', read: elixir },
  c: { title: 'C', ends: 'c h', comments: 'slashes', read: c },
  cpp: { title: 'C++', ends: 'cc cpp cxx hh hpp hxx ipp inl', comments: 'slashes', read: c },
  objc: { title: 'Objective-C', ends: 'm mm', comments: 'slashes', read: c },
  swift: { title: 'Swift', ends: 'swift', comments: 'blocks', read: swift },
  dart: { title: 'Dart', ends: 'dart', comments: 'slashes', read: dart },
  lua: { title: 'Lua', ends: 'lua', comments: 'dashes', read: lua },
  zig: { title: 'Zig', ends: 'zig', comments: 'slashes', read: zig },
  hs: { title: 'Haskell', ends: 'hs', comments: 'dashes', read: haskell },
  pl: { title: 'Perl', ends: 'pl pm', comments: 'hash', read: perl },
  sh: { title: 'Shell', ends: 'sh bash zsh', comments: 'shell', read: shell },
  css: { title: 'CSS', ends: 'css scss sass less', comments: 'slashes', read: css },
  html: { title: 'HTML', ends: 'html htm', comments: 'views', read: page },
  sql: { title: 'SQL', ends: 'sql', comments: 'dashes', read: sql },
  prisma: { title: 'Prisma', ends: 'prisma', comments: 'slashes', read: prisma },
  proto: { title: 'Protocol Buffers', ends: 'proto', comments: 'slashes', read: proto },
  graphql: { title: 'GraphQL', ends: 'graphql gql', read: graphql },
  tf: { title: 'Terraform', ends: 'tf', comments: 'hash', read: terraform },
  // The pages a server draws.
  erb: { title: 'ERB', ends: 'erb rhtml', comments: 'views', read: both(page, erb) },
  haml: { title: 'Haml', ends: 'haml', comments: 'indented', read: haml },
  slim: { title: 'Slim', ends: 'slim', comments: 'indented', read: haml },
  blade: { title: 'Blade', ends: 'blade.php', comments: 'views', read: both(page, blade) },
  twig: { title: 'Twig', ends: 'twig', comments: 'views', read: page },
  jinja: { title: 'Jinja', ends: 'jinja jinja2 j2 njk', comments: 'views', read: page },
  liquid: { title: 'Liquid', ends: 'liquid', comments: 'views', read: page },
  hbs: { title: 'Handlebars', ends: 'hbs handlebars mustache', comments: 'views', read: both(page, handlebars) },
  ejs: { title: 'EJS', ends: 'ejs', comments: 'views', read: both(page, ejs) },
  pug: { title: 'Pug', ends: 'pug jade', comments: 'indented', read: pug },
  tmpl: { title: 'Go template', ends: 'gohtml html.tmpl', comments: 'views', read: page },
  heex: { title: 'HEEx', ends: 'heex leex eex', comments: 'views', read: page },
  jsp: { title: 'JSP', ends: 'jsp jspf', comments: 'views', read: both(page, jsp) },
  ftl: { title: 'FreeMarker', ends: 'ftl ftlh', comments: 'views', read: both(page, jsp) },
}
const VIEWS = new Set('html razor erb haml slim blade twig jinja liquid hbs ejs pug tmpl heex jsp ftl'.split(' '))
// isView says whether a file is what a page is drawn from, isMarkup whether a language is one of such files.
export const isMarkup = (language) => VIEWS.has(language)
export const isView = (path) => VIEWS.has(languageOf(path)) || path.endsWith('.jbuilder')

const BY_END = new Map(Object.entries(LANGUAGES).flatMap(([id, { ends }]) => ends.split(' ').map((end) => [end, id])))

// languageOf is a file's language by its name; null for one that is not source.
export function languageOf(path) {
  const name = path.slice(path.lastIndexOf('/') + 1)
  const dot = name.lastIndexOf('.')
  if (dot <= 0) return null
  const end = name.slice(dot + 1).toLowerCase()
  // Of two ends the last says little: order.blade.php is no PHP.
  const two = end === 'php' || end === 'tmpl' ? BY_END.get(name.slice(name.lastIndexOf('.', dot - 1) + 1).toLowerCase()) : null
  return two ?? BY_END.get(end) ?? (end === 'tmpl' && /(^|\/)(templates|views)\//.test(path) ? 'tmpl' : null)
}

// ---- files that are not the project's own architecture, or stand beside it

const THEIRS = /(^|\/)(node_modules|bower_components|jspm_packages|vendor|vendored|compiled|third_party|third-party|external|Pods|Carthage|\.yarn|site-packages|dist|build|out|target|coverage|__pycache__|\.next|\.nuxt)\//
const MADE = /(\.min\.(js|css)|[-.]bundle\.js|\.pb\.(go|cc|h)|_pb2(_grpc)?\.pyi?|\.g\.dart|\.freezed\.dart|\.designer\.cs|\.d\.ts)$/i
// A program wrote these too, by their names. One of JavaScript is read all the same: it may be the client of a server.
const WRITTEN = /(^|\/)(generated|gen)\/|[._](generated|gen)\.\w+$/i
// A board of Design is a picture of the product: the product is not made of its pages.
const DRAWN = /(^|\/)design\/boards\//
const TEST = /(^|\/)(tests?|__tests__|specs?|e2e|testing|test[_-]?(data|fixtures?|support|utils?|helpers?)|fixtures?|__fixtures__|__mocks__|mocks?|cypress|playwright|androidTest)\/|[._-](test|tests|spec|specs|stories|cy)\.\w+$|\.(test|spec)\.[\w.-]+$|_tests?\.(go|py|rb|exs|dart|cc|cpp|c|rs)$|(^|\/)tests?\.rs$|(^|\/)test_[^/]*\.py$|(^|\/)conftest\.py$|[a-z](Test|Tests|Spec|IT)\.(java|kt|scala|groovy|cs|swift|php)$/

export const isTheirs = (path) => THEIRS.test(path) || DRAWN.test(path) || MADE.test(path) || (WRITTEN.test(path) && !/\.[cm]?[jt]sx?$/.test(path))
export const isTest = (path) => TEST.test(path)
// A file of these languages is a component, its code and what it shows in one: who shows it runs all that is in it.
export const isComponent = (language) => language === 'vue' || language === 'svelte' || language === 'astro'

// ---- the facts

// They hold no code that asks a table or sends a message.
const NEITHER = new Set(['css', 'sql', 'prisma', 'proto', 'graphql', 'tf', 'sh', ...VIEWS])
NEITHER.delete('razor')

// startsItself says whether a file is made to be run: a script, or a Python module that is one too.
const startsItself = (text) => /^#![^[]/.test(text) || /^if\s+__name__\s*==\s*['"]__main__['"]/m.test(text)

// With every, what is offered and used is told of each line that says it; the scan keeps the first.
export function factsOf(path, whole, { every = false } = {}) {
  const text = whole.startsWith('\uFEFF') ? whole.slice(1) : whole
  const id = languageOf(path)
  const language = LANGUAGES[id]
  const lines = linesOf(text)
  const out = {
    path,
    uses: [],
    says: [],
    names: [],
    offers: [],
    words: new Map(),
    use(line, spec, kind = '', names = undefined) {
      const said = spec?.trim()
      if (said && said.length < 300 && this.uses.length < MOST.uses) this.uses.push(names ? [line, said, kind, names] : kind ? [line, said, kind] : [line, said])
    },
    name(line, name) {
      if (this.names.length < MOST.names) this.names.push([line, name])
    },
    offer(line, kind, words, by) {
      if (this.offers.length < MOST.offers && words.length < 200) this.offers.push(by ? [line, kind, words, by] : [line, kind, words])
    },
    call(line, method, address) {
      this.offer(line, 'call', `${method.toUpperCase()} ${address}`)
    },
    word(line, word) {
      if (this.words.size < MOST.words && !this.words.has(word)) this.words.set(word, line)
    },
  }
  if (language) {
    const said = bare(text, language.comments)
    language.read(said, lines, out)
    if (!NEITHER.has(id)) {
      tables(id, text, said, lines, out, language.comments)
      messages(id, said, lines, out)
      clients(id, said, lines, out)
      starts(id, said, lines, out)
      views(id, said, lines, out)
    } else if (id === 'html') clients(id, said, lines, out)
  }
  const facts = { lines: lines.count, uses: every ? out.uses : tidy(out.uses), says: out.says, names: out.names, offers: every ? out.offers : tidy(out.offers) }
  // What a program wrote is not the project's own architecture, but for the client through which it calls its server.
  // One that only passes on what others give may be the way to that client: the scan looks.
  const packed = (id === 'js' || id === 'ts') && isPacked(text)
  if (packed || ((WRITTEN.test(path) || isMade(text, language?.comments)) && !out.offers.some(([, kind]) => kind === 'call'))) facts.made = !packed && !out.names.length && out.uses.some(([, spec]) => spec[0] === '.') ? 'door' : true
  if (startsItself(text)) facts.starts = true
  for (const [, name] of out.names) out.words.delete(name)
  if (out.words.size) facts.words = [...out.words].flat().join(' ')
  if (out.types) facts.types = out.types
  if (out.gives) facts.gives = out.gives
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

// resolve.js: where an import leads: to a file or a folder of the project, to a package outside it, or nowhere the
// scan can see. Each language has its own way to name a file; what a project's manifests say comes first, then the
// places where such projects keep their code.
import { shown } from './drawn.js'
import { packageOf } from './outside.js'
import { isTest, isTheirs, languageOf } from './languages.js'

export const dirOf = (path) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '')
export const baseOf = (path) => path.slice(path.lastIndexOf('/') + 1)
const stemOf = (path) => baseOf(path).replace(/\.[^.]+$/, '')
const crateOf = (name) => name.replaceAll('-', '_') // as code writes it

// join puts a path to a folder's own, with . and .. worked out; null when it leaves the project.
export function join(folder, path) {
  const out = folder ? folder.split('/').filter(Boolean) : []
  for (const step of path.split('/')) {
    if (!step || step === '.') continue
    if (step !== '..') out.push(step)
    else if (!out.length) return null
    else out.pop()
  }
  return out.join('/')
}

// near counts the folders two paths share from the top.
function near(a, b) {
  const [one, two] = [a.split('/'), b.split('/')]
  let i = 0
  while (i < one.length - 1 && one[i] === two[i]) i++
  return i
}
// up lists a folder and those above it, the nearest first.
export function up(folder) {
  const out = [folder]
  while (folder) out.push((folder = dirOf(folder)))
  return out
}

const NOTHING = { nothing: true } // it comes with the language, or says nothing of a file
const LOST = { lost: true }
const NONE = {} // no manifest asks for anything
const to = (...paths) => ({ to: [...new Set(paths)] })
const FAMILY = { ts: 'js', vue: 'js', svelte: 'js', astro: 'js', kt: 'java', scala: 'java', groovy: 'java', razor: 'cs', cpp: 'c', objc: 'c', erb: 'rb', haml: 'rb', slim: 'rb', blade: 'php', heex: 'ex' }

// missing is what an import that names a file leads to when the file is not there: what a program writes while the
// project is built is not lost, git only does not hold it.
const WRITTEN = /\.(g|gr|freezed|config|mocks|pb|pbenum|pbgrpc|gen|generated)\.\w+$|\.(gen|generated)$|(^|\/)(__generated__|\.svelte-kit|\.velite|\.contentlayer)\//
const missing = (path, spec) => (path !== null && (WRITTEN.test(path) || isTheirs(path) || isTheirs(`${path}/`)) ? NOTHING : WRITTEN.test(spec) ? NOTHING : LOST)
// sourceOf is where what is built comes from: the source of dist/x.js is src/x.
const sourceOf = (path) => path.replace(/(^|\/)(?:dist|build|lib|out|esm|cjs|es)\/(?:(?:esm|cjs|es|types)\/)?(?=[^/])/, '$1src/').replace(/(\.d)?\.[mc]?[jt]sx?$/, '')

// Finder knows a project's files, its manifests and what its files say they are; find tells where a use leads.
export class Finder {
  // paths: all files of the project; facts: path to facts; manifests: path to what it says; aliases: a beginning of
  // an import to the folder it stands for, as people wrote it into the project's map.
  constructor({ paths, facts, manifests, aliases = {} }) {
    this.paths = paths instanceof Set ? paths : new Set(paths)
    this.facts = facts
    this.manifests = manifests
    this.aliases = Object.entries(aliases).sort((a, b) => b[0].length - a[0].length)
    this.folders = new Set([''])
    this.byName = new Map()
    for (const path of this.paths) {
      const name = baseOf(path)
      this.byName.get(name)?.push(path) ?? this.byName.set(name, [path])
      for (let folder = dirOf(path); !this.folders.has(folder); folder = dirOf(folder)) this.folders.add(folder)
    }
    this.kept = new Map()
  }

  // once works something out on its first use: most projects need the tables of one or two languages. It is kept by a
  // name, or by the object it is of.
  once(name, make) {
    if (!this.kept.has(name)) this.kept.set(name, make())
    return this.kept.get(name)
  }
  kind(kind) {
    return this.once(`kind ${kind}`, () => [...this.manifests].filter(([, said]) => said.kind === kind).map(([path, said]) => [dirOf(path), said, path]))
  }
  // standing are the manifests of a kind by the folder they stand in.
  standing(kind) {
    return this.once(`standing ${kind}`, () => new Map(this.kind(kind).map((one) => [one[0], one])))
  }
  // above is the nearest manifest of a kind that stands in a file's folder or over it.
  above(kind, path) {
    const all = this.standing(kind)
    let folder = dirOf(path)
    while (folder && !all.has(folder)) folder = dirOf(folder)
    return all.get(folder) ?? null
  }
  // meant is the project's own package that a file names: [folder, what its manifest says], of several the nearest. One
  // that stands among the tests often has the name of what it stands in for: only a test means that.
  meant(kind, name, from) {
    const all = this.once(`named ${kind}`, () => Map.groupBy(this.kind(kind).filter(([, said]) => said.name), ([, said]) => (kind === 'cargo' ? crateOf(said.lib ?? said.name) : said.name))).get(name)
    if (!all) return null
    const test = isTest(from)
    return this.once(`meant ${kind} ${name} ${test} ${dirOf(from)}`, () => {
      const fits = all.filter(([folder]) => test || !isTest(`${folder}/`))
      return fits.sort(([a], [b]) => near(`${b}/x`, from) - near(`${a}/x`, from) || a.length - b.length)[0] ?? null
    })
  }
  // ending finds the file whose path ends so, nearest to the one that asks.
  ending(path, from, fits = () => true) {
    const found = (this.byName.get(baseOf(path)) ?? []).filter((one) => (one === path || one.endsWith(`/${path}`)) && fits(one) && one !== from)
    return found.sort((a, b) => near(b, from) - near(a, from) || a.length - b.length)[0] ?? null
  }
  first(paths) {
    return paths.find((path) => path !== null && this.paths.has(path)) ?? null
  }
  join(folder, path) {
    return join(folder, path)
  }

  find(from, use) {
    const language = languageOf(from)
    const [, spec, kind = ''] = use
    if (kind === 'name') return language === 'rb' && /^[A-Z:][\w:]*$/.test(spec) ? WAYS.rb.call(this, from, spec, [0, spec, 'const']) : this.named(from, spec)
    if (kind === 'view') {
      const files = shown(this, from, spec, near)
      return files.length ? to(...files) : NOTHING
    }
    if (kind === 'by') {
      const found = this.ending(language === 'php' ? `${spec.replace(/^App\\Http\\/, '').replaceAll('\\', '/')}.php` : `app/controllers/${spec}_controller.rb`, from)
      return found ? to(found) : NOTHING
    }
    const said = this.alias(spec)
    if (said) {
      const found = this.script(said) ?? this.first([said, `${said}.py`, `${said}/__init__.py`]) ?? (this.folders.has(said) ? said : null)
      if (found) return to(found)
    }
    const found = (WAYS[FAMILY[language] ?? language] ?? WAYS.path).call(this, from, spec, use)
    return found.lost ? (this.mounted(from, spec) ?? found) : found
  }
  // mounted is what stands in a folder that a program puts beside the file while it runs, under a name that begins with
  // ~: '../~kit/html.js' is html.js in the folder kit, the nearest one. Where the project has none it is not lost either:
  // it comes with the program, as the kit of Forge does with every extension.
  mounted(from, spec) {
    const [, name, rest] = /^(?:\.{1,2}\/)+~([\w-]+)\/([^?#]+)/.exec(spec) ?? []
    if (!name) return null
    const found = this.ending(`${name}/${rest}`, from)
    return found ? to(found) : NOTHING
  }

  alias(spec) {
    const bare = spec.replace(/^(\.{1,2}\/)+/, '')
    const [start, folder] = this.aliases.find(([begin]) => bare.startsWith(begin) || spec.startsWith(begin)) ?? []
    return start === undefined ? null : join(folder, (bare.startsWith(start) ? bare : spec).slice(start.length))
  }

  // named is a file another one runs or reads by its name, in a string.
  named(from, spec) {
    const path = spec.replace(/^.*[$}{)]\w*\//, '').replace(/^(\.{0,2}\/)+/, '')
    // A name such as main.py stands in many folders and says little: only one that few files can have is looked for.
    const found = this.first([join(dirOf(from), spec.replace(/^\//, '')), path]) ?? (/\/|\w[-_]\w/.test(path) ? this.ending(path, from) : null)
    return found && found !== from ? to(found) : NOTHING
  }

  // script finds a JavaScript or TypeScript file by its path without an end, as every bundler does.
  script(path) {
    if (path === null) return null
    if (this.paths.has(path)) return path
    const ends = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.vue', '.svelte', '.astro', '.d.ts', '.json', '.css', '.scss']
    for (const end of ends) if (this.paths.has(path + end)) return path + end
    // An import may say .js where the file is .ts.
    const bare = path.replace(/\.([mc]?)jsx?$/, '')
    if (bare !== path) for (const end of ['.ts', '.tsx', '.mts', '.cts']) if (this.paths.has(bare + end)) return bare + end
    const index = path ? `${path}/index` : 'index'
    for (const end of ends) if (this.paths.has(index + end)) return index + end
    return null
  }

  outside(kind, spec, from) {
    const needs = this.needs(kind, dirOf(from))
    const known = this.once(needs, () => new Map())
    const name = `${kind} ${spec}`
    if (!known.has(name)) {
      const found = packageOf(kind, spec, needs)
      known.set(name, found ? { out: found } : NOTHING)
    }
    return known.get(name)
  }
  // needs are the packages that the manifests in a folder and over it ask for: one object for all folders under the
  // same manifests.
  needs(kind, folder) {
    const family = { npm: 'npm', py: 'py', go: 'go', crate: 'cargo', cs: 'cs' }[kind]
    if (!family) return NONE
    return this.once(`needs ${family} ${folder}`, () => {
      const own = this.once(`needs ${family}`, () => Map.groupBy(this.kind(family), ([at]) => at)).get(folder)
      const over = folder ? this.needs(kind, dirOf(folder)) : NONE
      return own ? Object.assign({}, over, ...own.map(([, said]) => said.needs)) : over
    })
  }

  // ---- packages of npm

  // member is the file one of the project's own packages is entered by: a workspace imports them as it would any other.
  member([folder, said], rest) {
    const listed = rest ? this.pattern(said.exports ?? {}, `./${rest}`) : (said.exports?.['.'] ?? [])
    const tries = [...listed, ...(rest ? [rest, `src/${rest}`] : [said.entry, 'src/index', 'index', 'src/main', 'lib/index'])].filter(Boolean)
    for (const one of tries) {
      // What it exports is often built.
      const found = this.script(join(folder, one)) ?? this.script(join(folder, sourceOf(one.replace(/^\.\//, ''))))
      if (found) return found
    }
    return folder
  }
  // pattern looks a name up in a map whose names may hold one star; the longest that fits wins.
  pattern(map, name) {
    if (map[name]) return map[name]
    const stars = Object.keys(map).filter((key) => {
      const [head, tail] = key.split('*')
      return tail !== undefined && name.startsWith(head) && name.endsWith(tail) && name.length >= head.length + tail.length
    })
    const key = stars.sort((a, b) => b.length - a.length)[0]
    if (!key) return []
    const [head, tail] = key.split('*')
    return map[key].map((path) => path.replaceAll('*', name.slice(head.length, name.length - tail.length)))
  }
  // shortened are the short ways that the settings of bundlers give, each file's for the package it stands in: only those
  // that lead to something of the project. A helper often makes them from a folder further up.
  shortened() {
    return this.once('short ways', () =>
      this.kind('bundler').map(([at, said, path]) => {
        const over = up(at)
        const here = (way) => over.map((one) => join(one, way)).find((one) => one !== null && (this.folders.has(one) || this.script(one)))
        const map = {}
        for (const [name, way] of said.ways ?? []) {
          const found = here(way.replace(/\/\*$/, ''))
          if (found === undefined || !found) continue
          const own = name.replace(/\/\*$/, '').replace(/\$$/, '')
          if (!name.endsWith('/*') && !name.endsWith('/')) map[own] ??= [found]
          if (own === name || name.endsWith('/*')) map[`${own.replace(/\/$/, '')}/*`] ??= [`${found}/*`]
        }
        return [this.above('npm', path)?.[0] ?? at, { map, bases: (said.folders ?? []).map(here).filter(Boolean) }]
      }),
    )
  }
  // configs are what the tsconfig files over a folder say, with those they extend, and then the settings of bundlers.
  configs(folder) {
    return this.once(`configs ${folder}`, () => {
      const all = this.once('ts', () => {
        const map = new Map()
        for (const [at, said, path] of this.kind('ts')) map.get(at)?.push([path, said]) ?? map.set(at, [[path, said]])
        return map
      })
      const out = []
      const take = (path, said, deep = 0) => {
        const at = dirOf(path)
        if (said.paths) out.push({ map: said.paths, at: join(at, said.base ?? '.') })
        if (said.base) out.push({ base: join(at, said.base) })
        for (const one of deep < 5 ? (said.up ?? []) : []) {
          const parent = one.startsWith('.') ? this.first([join(at, one), join(at, `${one}.json`)]) : null
          if (parent && this.manifests.get(parent)?.kind === 'ts') take(parent, this.manifests.get(parent), deep + 1)
        }
      }
      for (const one of up(folder)) for (const [path, said] of all.get(one) ?? []) take(path, said)
      for (const one of up(folder)) {
        for (const [at, { map, bases }] of this.shortened()) if (at === one) out.push({ map, at: '' }, ...bases.map((base) => ({ base })))
      }
      return out.filter(({ at, base }) => (at ?? base) !== null)
    })
  }

  // ---- what files say they are: the names of modules, packages and classes

  // called maps each name the files of some languages say they are, or define, to where that is.
  called(languages) {
    return this.once(`called ${languages}`, () => {
      const names = new Map()
      const spaces = new Map()
      const add = (map, name, path) => map.get(name)?.add(path) ?? map.set(name, new Set([path]))
      for (const [path, said] of this.facts) {
        const language = languageOf(path)
        if (!languages.includes(language)) continue
        for (const space of said.says) add(spaces, space, path)
        const space = said.says[0]
        for (const [, name] of said.names) add(names, space ? `${space}.${name}` : name, path)
        if (space) add(names, `${space}.${stemOf(path)}`, path)
      }
      return { names, spaces }
    })
  }
  // constant is the file of a class or module of Ruby by its name, as it is said within some others: Ruby looks in each
  // of those around it, from the inside out. The file itself is an answer too.
  constant(from, name, around) {
    const { paths, defined, tests } = this.once('ruby', () => rubiesOf(this.paths, this.facts))
    const test = isTest(from)
    const steps = squeezed(name).split('/')
    for (let n = name.startsWith('::') ? 0 : around.length; n >= 0; n--) {
      const over = around.slice(0, n).map((one) => `${squeezed(one)}/`).join('')
      // A constant in it, Limits::MAX, stands in the file of Limits.
      for (let m = steps.length; m > 0; m--) {
        const key = over + steps.slice(0, m).join('/')
        const found = paths.get(key) ?? defined.get(key) ?? (test ? tests.get(key) : null)
        if (found) return found.has(from) ? from : this.nearest(found, from)
      }
    }
    return null
  }
  // words are the types of the project a file names with no import to say where they are, as C# and Swift do:
  // [{line, name, to}].
  words(from) {
    if (this.wordsOf?.from === from) return this.wordsOf.all
    const all = []
    const said = this.facts.get(from)?.words?.split(' ') ?? []
    const find = said.length && NAMES[FAMILY[languageOf(from)] ?? languageOf(from)]?.call(this, from)
    for (let i = 0; find && i < said.length; i += 2) {
      const found = this.nearest(find(said[i]), from)
      if (found && found !== from) all.push({ line: Number(said[i + 1]), name: said[i].replace(/^\./, ''), to: found })
    }
    this.wordsOf = { from, all }
    return all
  }
  nearest(paths, from) {
    if (!paths) return undefined
    const all = [...paths]
    return all.length < 2 ? all[0] : all.sort((a, b) => near(b, from) - near(a, from) || a.length - b.length || (a < b ? -1 : 1))[0]
  }
  // folderOf is the folder most of some files stand in.
  folderOf(paths, from) {
    const count = new Map()
    for (const path of paths) count.set(dirOf(path), (count.get(dirOf(path)) ?? 0) + 1)
    return [...count].sort((a, b) => b[1] - a[1] || near(`${b[0]}/x`, from) - near(`${a[0]}/x`, from))[0][0]
  }
}

// ---- the names of Ruby

// Rails finds Billing::Invoice in billing/invoice.rb of any folder under app, or in lib, and what the project calls one
// word, ActivityPub in activitypub/, it says in a setting: so names and paths are held against each other with nothing
// between their words.
const squeezed = (name) => name.replace(/^::/, '').replaceAll('::', '/').replaceAll('_', '').toLowerCase()
const LOADED = /(?<=^|\/)(?:app\/[^/]+(?:\/concerns)?|lib)\//g
// What a project adds to a class of Ruby or of a library is not where that class is.
const PATCHES = /(^|\/)(core_ext|ext|extensions|monkey_?patch(es)?|patches|refinements|initializers)\//
const GIVEN = /^(?:object|kernel|module|class|string|symbol|array|hash|integer|float|numeric|range|regexp|time|date|datetime|struct|set|io|file|dir|proc|method|nilclass|trueclass|falseclass|exception|standarderror|comparable|enumerable|enumerator|math|process|thread|random|json|yaml|uri|net|openssl|logger|active(?:record|support|model|job|storage)|action(?:controller|view|mailer|dispatch|cable|text|mailbox)|rails|rack|rspec|minitest|capybara|sidekiq|redis|devise|faraday|nokogiri|arel|mail)(?:\/|$)/
// rubiesOf maps the names of the classes and modules to their files: paths by where Rails looks for them, defined by what
// the files say, and tests by what those of the tests do, which nobody else has.
function rubiesOf(all, facts) {
  const [paths, defined, tests] = [new Map(), new Map(), new Map()]
  const add = (map, name, path) => map.get(name)?.add(path) ?? map.set(name, new Set([path]))
  // Of a large project not every file is read, but all have a name.
  for (const path of all) if (path.endsWith('.rb')) for (const { index, 0: root } of path.matchAll(LOADED)) add(paths, squeezed(path.slice(index + root.length, -3)), path)
  for (const [path, { says }] of facts) {
    if (languageOf(path) !== 'rb') continue
    if (!PATCHES.test(path)) for (const name of says.map(squeezed)) if (!GIVEN.test(name)) add(isTest(path) ? tests : defined, name, path)
  }
  return { paths, defined, tests }
}

// ---- where a type stands that a file only names; each answers how to look one up from a file, as a set of files

// Nuxt, and plugins of Vite that do as it does, bring what a project has to its files without an import.
const BRINGERS = /^(?:nuxt(?:-edge|-nightly|3)?|unplugin-(?:vue-components|auto-import))$/
// titlesOf are the names of a component by the folders and the file it stands in, under components/: nav/button/Home.vue is
// NavButtonHome or Home, and status/StatusCard.vue is StatusCard.
const wordsIn = (name) => name.split(/[^A-Za-z0-9]+|(?<=[a-z0-9])(?=[A-Z])/).filter(Boolean)
function titlesOf(path) {
  const steps = path.replace(/\.\w+$/, '').replace(/\.(?:client|server|global|island)$/, '').split('/')
  const last = steps.pop()
  const own = last === 'index' ? [] : wordsIn(last)
  const over = steps.flatMap(wordsIn)
  const said = (words) => words.map((word) => word.slice(0, 1).toUpperCase() + word.slice(1)).join('')
  let same = Math.min(over.length, own.length)
  while (same && said(over.slice(-same)) !== said(own.slice(0, same))) same--
  return [said([...over.slice(0, over.length - same), ...own]), said(own.length ? own : over.slice(-1))]
}

const CS = ['cs', 'razor']
const NAMES = {
  // The components of a project go by the names of their paths, and what its composables/ and utils/ give by its own.
  js(from) {
    const pack = this.above('npm', from)
    if (!pack || ![...Object.keys(pack[1].needs), ...(pack[1].dev ?? [])].some((name) => BRINGERS.test(name))) return null
    const all = this.once(`brought to ${pack[0]}`, () => {
      const map = new Map()
      const add = (name, path) => map.get(name)?.add(path) ?? map.set(name, new Set([path]))
      for (const [path, said] of this.facts) {
        if (pack[0] && !path.startsWith(`${pack[0]}/`)) continue
        const [, shown] = /(?:^|\/)components\/(.+\.vue)$/.exec(path) ?? []
        const [title, short] = shown ? titlesOf(shown) : []
        if (title) add(title, path)
        if (short && short !== title) add(` ${short}`, path)
        if (title) continue
        if (/(?:^|\/)(?:composables|utils|stores|shared)\//.test(path) && !isTest(path)) for (const [, name] of said.names) add(name, path)
      }
      return map
    })
    return (word) => all.get(word) ?? all.get(` ${word}`)
  },
  // A C# file sees the types of its own namespace and of those around it, of those it says it uses, and of those its
  // project uses in all files.
  cs(from) {
    const { names } = this.called(CS)
    const { says, uses } = this.facts.get(from)
    const around = says.flatMap((name) => name.split('.').map((_, i, steps) => steps.slice(0, steps.length - i).join('.')))
    const project = this.above('cs', from)
    const global = this.once('cs global', () =>
      [...this.facts].flatMap(([path, said]) => {
        const language = languageOf(path)
        const all = language === 'razor' && baseOf(path) === '_Imports.razor'
        const specs = CS.includes(language) ? said.uses.filter(([, , kind]) => all || kind === 'global').map(([, spec]) => spec) : []
        return specs.length ? [[path, specs]] : []
      }),
    )
    const everywhere = this.once(`cs ${project?.[0]}`, () => [
      ...new Set([...(project?.[1].usings ?? []), ...global.filter(([path]) => !project?.[0] || path.startsWith(`${project[0]}/`)).flatMap(([, specs]) => specs)]),
    ])
    const spaces = [...new Set([...around, ...uses.filter(([, , kind]) => kind !== 'name').map(([, spec]) => spec), ...everywhere])]
    const pages = this.once('razor', () => {
      const map = new Map()
      for (const path of this.facts.keys()) if (languageOf(path) === 'razor') map.get(stemOf(path))?.add(path) ?? map.set(stemOf(path), new Set([path]))
      return map
    })
    return (word) => {
      const name = word.replace(/^\./, '')
      for (const space of spaces) if (names.has(`${space}.${name}`)) return names.get(`${space}.${name}`)
      for (const space of spaces) if (names.has(`${space}.${name}Attribute`)) return names.get(`${space}.${name}Attribute`)
      // A type outside of any namespace, and a page, which has the name of its file.
      return names.get(name) ?? (languageOf(from) === 'razor' ? pages.get(name) : undefined)
    }
  },
  // A page of Rails calls the helpers of the project, and what its controllers say is one: the only names of Ruby among
  // those a file gives that begin small.
  rb() {
    const all = this.once('helpers', () => {
      const map = new Map()
      for (const [path, said] of this.facts) {
        if (languageOf(path) === 'rb') for (const [, name] of said.names) if (/^[a-z_]/.test(name)) map.get(name)?.add(path) ?? map.set(name, new Set([path]))
      }
      return map
    })
    return (word) => all.get(word)
  },
  // A C file calls the functions of any other it is linked with.
  c() {
    const { names } = this.called(['c', 'cpp'])
    return (word) => names.get(word)
  },
  // A Swift file sees all types of its module, and of those it imports: the targets of a package, or all of an app.
  swift(from) {
    const { names } = this.called(['swift'])
    const targets = this.once('swift targets', () => this.kind('swift').flatMap(([folder, said]) => Object.entries(said.targets).map(([name, path]) => [name, [path, `Sources/${name}`, `Tests/${name}`, name].filter(Boolean).map((one) => join(folder, one)).find((one) => this.folders.has(one))])).filter(([, folder]) => folder !== undefined))
    const own = targets.find(([, folder]) => from.startsWith(`${folder}/`))
    const seen = own && [own, ...targets.filter(([name]) => this.facts.get(from).uses.some(([, spec]) => spec === name))].map(([, folder]) => `${folder}/`)
    return (word) => {
      const all = names.get(word)
      return seen && all ? [...all].filter((path) => seen.some((folder) => path.startsWith(folder))) : all
    }
  },
}

// ---- one way for each family of languages; `this` is the finder

const WAYS = {
  // look finds a file by a path without its end: a stylesheet has ends of its own.
  js(from, raw, use, look = (path) => this.script(path)) {
    const spec = raw.replace(/^[\w-]+!/, '').replace(/[?#](?!\/)[^/]*$/, (tail) => (raw.startsWith('#') && tail.length === raw.length ? tail : ''))
    if (/^https?:\/\//.test(spec)) return NOTHING
    if (/^\.\.?(\/|$)/.test(spec)) {
      // The types SvelteKit writes for each page.
      if (/^\.\/\$types(\.\w+)?$/.test(spec)) return NOTHING
      const path = join(dirOf(from), spec)
      let found = look(path) ?? (path !== null && look(sourceOf(path)))
      // A folder with a manifest of its own is entered where that says, as by require('..') in the tests of a package.
      const own = this.standing('npm').get(path)
      if (own?.[1].entry && (!found || dirOf(found) === path)) found = this.member(own) || found
      return found ? to(found) : path !== null && this.folders.has(path) ? to(path) : missing(path, spec)
    }
    const pack = this.above('npm', from)
    const root = pack?.[0] ?? ''
    if (spec.startsWith('/')) {
      const found = [root, '', join(root, 'public'), join(root, 'src'), dirOf(from)].map((folder) => look(join(folder, spec))).find(Boolean)
      return found ? to(found) : missing(join(root, spec), spec)
    }
    if (spec.startsWith('#') && pack?.[1].imports) {
      const found = this.pattern(pack[1].imports, spec).map((path) => look(join(root, path))).find(Boolean)
      if (found) return to(found)
    }
    for (const { map, at, base } of this.configs(dirOf(from))) {
      const tries = map ? this.pattern(map, spec).map((path) => join(at, path)) : [join(base, spec)]
      const found = tries.map((path) => look(path)).find(Boolean)
      if (found) return to(found)
    }
    const [, name, rest] = /^((?:@[^/]+\/)?[^/]+)\/?(.*)$/.exec(spec) ?? []
    const member = name && this.meant('npm', name, from)
    if (member) return to(this.member(member, rest))
    const short = /^(@|~|@@|\$lib|\$)\//.exec(spec)
    if (short) {
      const tail = spec.slice(short[0].length)
      const found = [...new Set([root, ''])].flatMap((one) => [join(one, short[1] === '$lib' ? 'src/lib' : 'src'), one, join(one, 'app')]).map((folder) => look(join(folder, tail))).find(Boolean)
      return found ? to(found) : missing(join(root, tail), spec)
    }
    if (rest && !pack?.[1].needs[name]) {
      const found = [root, join(root, 'src')].map((folder) => look(join(folder, spec))).find(Boolean)
      if (found) return to(found)
    }
    return this.outside('npm', spec, from)
  },

  py(from, spec, [, , , names]) {
    const module = (path) => this.first([`${path}.py`, `${path}/__init__.py`, `${path}.pyi`])
    const here = dirOf(from)
    // A name that is a module of its own is what is meant; of the others, the package's first file.
    const inside = (path) => {
      const own = module(path)
      const whole = own && !own.endsWith('/__init__.py')
      const parts = (names ?? []).map((name) => (whole ? null : module(path ? `${path}/${name}` : name)))
      const found = [...parts.filter(Boolean), ...(own && (!names?.length || parts.includes(null)) ? [own] : [])]
      return found.length ? to(...found) : own ? to(own) : null
    }
    const dots = /^\.+/.exec(spec)?.[0].length ?? 0
    if (dots) {
      const folder = up(here)[dots - 1]
      const path = folder === undefined ? null : join(folder, spec.slice(dots).replaceAll('.', '/'))
      return (path !== null && (inside(path) ?? (this.folders.has(path) ? to(path) : null))) || LOST
    }
    const path = spec.replaceAll('.', '/')
    // Where Python would look: the folder of the script and those over it, then the roots of the project's packages.
    const roots = this.once('py roots', () => [...new Set(['', 'src', 'lib', ...this.kind('py').flatMap(([folder]) => [folder, join(folder, 'src')])])])
    for (const root of [...up(here).filter((folder) => !this.paths.has(`${folder}/__init__.py`) || folder === here), ...roots]) {
      const found = inside(join(root, path))
      if (found && !found.to.includes(from)) return found
    }
    // A folder of modules needs no __init__.py.
    for (const root of roots) if (path && this.folders.has(join(root, path)) && names?.length) return to(join(root, path))
    const known = this.outside('py', spec, from)
    if (known === NOTHING) return known
    // A folder the scripts put on Python's path themselves.
    const far = this.first([`${path}.py`]) ?? this.ending(`${path}.py`, from) ?? this.ending(`${path}/__init__.py`, from)
    return far ? to(far) : known
  },

  go(from, spec, [, , , names]) {
    const modules = this.once('go modules', () =>
      this.kind('go')
        .flatMap(([folder, said]) => [[said.module, folder], ...Object.entries(said.moved ?? {}).map(([name, path]) => [name, join(folder, path)])])
        .filter(([name, folder]) => name && folder !== null)
        .sort((a, b) => b[0].length - a[0].length),
    )
    const [name, root] = this.once(`go of ${spec}`, () => modules.find(([one]) => spec === one || spec.startsWith(`${one}/`)) ?? [])
    if (name === undefined) return this.outside('go', spec, from)
    const folder = join(root, spec.slice(name.length))
    if (!this.folders.has(folder)) return LOST
    const defined = this.once(`go ${folder}`, () => {
      const map = new Map()
      const files = this.once('go files', () => Map.groupBy([...this.facts.keys()].filter((path) => path.endsWith('.go')), dirOf))
      for (const path of files.get(folder) ?? []) for (const [, one] of this.facts.get(path).names) if (!map.has(one)) map.set(one, path)
      return map
    })
    const files = [...new Set((names ?? []).map((one) => defined.get(one)).filter(Boolean))]
    return files.length ? { to: files, by: (path) => names.filter((one) => defined.get(one) === path) } : to(folder)
  },

  rs(from, spec) {
    // The file a crate begins with: what its manifest says, or the usual ones.
    const begins = (folder, said) => this.first([...(said.at ? [join(folder, said.at)] : []), ...['src/lib.rs', 'src/main.rs', 'lib.rs', 'main.rs'].map((path) => join(folder, path)), ...(said.bins ?? []).map((path) => join(folder, path))])
    const [folder, said] = this.above('cargo', from) ?? []
    // Each test, example and program of a crate is a crate of its own.
    const apart = folder === undefined ? null : /^(?:tests|examples|benches|src\/bin)\/[^/]+/.exec(from.slice(folder ? folder.length + 1 : 0))?.[0]
    const root = apart
      ? (this.first([join(folder, `${apart}/main.rs`)]) ?? from)
      : folder !== undefined && said.name
        ? this.once(`crate ${folder}`, () => begins(folder, said))
        : this.once(`crate of ${dirOf(from)}`, () => up(dirOf(from)).map((one) => this.first([join(one, 'lib.rs'), join(one, 'main.rs')])).find(Boolean) ?? null)
    const base = root === null ? dirOf(from) : dirOf(root)
    // The longest beginning of a path that is a module's file.
    const module = (at, steps) => {
      for (let n = steps.length; n > 0; n--) {
        const path = join(at, steps.slice(0, n).join('/'))
        const found = this.first([`${path}.rs`, `${path}/mod.rs`])
        if (found) return found
      }
      return null
    }
    // The file of the module whose own modules stand in a folder.
    const holds = (at) => (at === base ? root : this.first([`${at}.rs`, `${at}/mod.rs`]))
    const own = from === root || /(^|\/)(mod|lib|main)\.rs$/.test(from) ? dirOf(from) : from.replace(/\.rs$/, '')
    const steps = spec.replace(/^::/, '').split('::').filter((step) => step && step !== '*')
    if (steps[0] === 'crate') {
      const found = module(base, steps.slice(1)) ?? root
      return found ? to(found) : LOST
    }
    if (steps[0] === 'self' || steps[0] === 'super') {
      let at = own
      let rest = steps
      while (rest[0] === 'self' || rest[0] === 'super') {
        if (rest[0] === 'super') at = dirOf(at)
        rest = rest.slice(1)
      }
      const found = module(at, rest) ?? holds(at)
      return found ? to(found) : NOTHING
    }
    // One that comes from another repository is not the one here that goes by its name.
    const away = this.once(`away ${dirOf(from)}`, () => {
      const all = this.once('away', () => new Map(this.kind('cargo').filter(([, said]) => said.away).map(([at, said]) => [at, said.away])))
      return new Set(up(dirOf(from)).flatMap((at) => all.get(at) ?? []))
    })
    const crate = away.has(steps[0]) ? null : this.meant('cargo', steps[0], from)
    if (crate) {
      const [at, its] = crate
      const first = this.once(`crate ${at}`, () => begins(at, its))
      return to(first ? (module(dirOf(first), steps.slice(1)) ?? first) : at)
    }
    const beside = module(own, steps)
    return beside && beside !== from ? to(beside) : this.outside('crate', steps[0] ?? '', from)
  },

  java(from, spec) {
    const { names, spaces } = this.called(['java', 'kt', 'scala', 'groovy'])
    const whole = spec.replace(/\.\*$/, '')
    if (whole === spec) {
      for (let name = spec; name.includes('.'); name = name.slice(0, name.lastIndexOf('.'))) if (names.has(name)) return to(this.nearest(names.get(name), from))
    }
    for (const name of [whole, whole.slice(0, whole.lastIndexOf('.'))]) if (spaces.has(name)) return to(this.folderOf(spaces.get(name), from))
    return names.has(whole) ? to(this.nearest(names.get(whole), from)) : this.outside('jvm', spec, from)
  },

  cs(from, spec, [, , kind]) {
    const { names, spaces } = this.called(CS)
    const all = spaces.get(spec)
    // A file is in its own namespace anyway; and which files of another are meant, the names in it tell.
    if (all) return all.has(from) || kind === 'global' || this.words(from).some(({ to: path }) => all.has(path)) ? NOTHING : to(this.folderOf(all, from))
    if (names.has(spec)) return to(this.nearest(names.get(spec), from))
    const over = this.once('cs over', () => new Set([...spaces.keys()].flatMap((name) => name.split('.').map((_, i, steps) => steps.slice(0, i).join('.')))))
    return over.has(spec) ? NOTHING : this.outside('cs', spec, from)
  },

  php(from, spec) {
    if (spec.startsWith('./')) {
      const found = this.first([join(dirOf(from), spec)]) ?? this.ending(spec.slice(2), from)
      return found ? to(found) : LOST
    }
    const roots = this.once('php roots', () => this.kind('php').flatMap(([folder, said]) => Object.entries(said.roots).map(([prefix, path]) => [prefix, join(folder, path)])).sort((a, b) => b[0].length - a[0].length))
    for (const [prefix, folder] of roots) {
      if (!spec.startsWith(prefix)) continue
      const path = join(folder, spec.slice(prefix.length).replaceAll('\\', '/'))
      if (this.paths.has(`${path}.php`)) return to(`${path}.php`)
      if (this.folders.has(path)) return to(path)
    }
    const { names } = this.called(['php'])
    const found = names.get(spec.replace(/\\(\w+)$/, '.$1'))
    return found ? to(this.nearest(found, from)) : roots.some(([prefix]) => spec.startsWith(prefix)) ? LOST : this.outside('php', spec, from)
  },

  rb(from, spec, [, , kind]) {
    if (kind === 'const') {
      const around = spec.split(' ')
      for (const name of around.pop().split('|')) {
        const found = this.constant(from, name, around)
        if (found) return found === from ? NOTHING : to(found)
      }
      return NOTHING
    }
    const path = spec.endsWith('.rb') ? spec : `${spec}.rb`
    if (spec.startsWith('./')) {
      const found = this.first([join(dirOf(from), path)])
      return found ? to(found) : LOST
    }
    const found = this.first([...this.kind('ruby').map(([folder]) => join(folder, `lib/${path}`)), `lib/${path}`, path])
    return found ? (found === from ? NOTHING : to(found)) : this.outside('ruby', spec, from)
  },

  c(from, spec) {
    const found = this.first([join(dirOf(from), spec), ...up(dirOf(from)).flatMap((folder) => [join(folder, `include/${spec}`), join(folder, `src/${spec}`), join(folder, spec)])]) ?? (/\.\w+$/.test(spec) ? this.ending(spec, from) : null)
    return found ? to(found) : NOTHING
  },

  ex(from, spec) {
    const { spaces } = this.called(['ex'])
    for (let name = spec; name; name = name.includes('.') ? name.slice(0, name.lastIndexOf('.')) : '') {
      if (spaces.has(name)) return spaces.get(name).has(from) ? NOTHING : to(this.nearest(spaces.get(name), from))
    }
    return NOTHING
  },

  swift(from, spec) {
    for (const [folder, said] of this.kind('swift')) {
      if (!(spec in said.targets)) continue
      const at = [said.targets[spec], `Sources/${spec}`, spec].filter(Boolean).map((path) => join(folder, path)).find((path) => this.folders.has(path))
      if (at !== undefined) return from.startsWith(`${at}/`) ? NOTHING : to(at)
    }
    const own = this.once('folders', () => new Map([...this.folders].toReversed().map((folder) => [baseOf(folder), folder]))).get(spec)
    return own ? (from.startsWith(`${own}/`) ? NOTHING : to(own)) : this.outside('swift', spec, from)
  },

  dart(from, spec) {
    const own = /^package:([^/]+)\/(.*)$/.exec(spec)
    if (own) {
      const pack = this.kind('dart').find(([, said]) => said.name === own[1])
      const found = pack && this.first([join(pack[0], `lib/${own[2]}`)])
      return found ? to(found) : this.outside('dart', spec, from)
    }
    if (spec.startsWith('dart:')) return NOTHING
    const found = this.first([join(dirOf(from), spec)])
    return found ? to(found) : missing(join(dirOf(from), spec), spec)
  },

  hs(from, spec) {
    const found = this.called(['hs']).spaces.get(spec)
    return found ? to(this.nearest(found, from)) : NOTHING
  },
  pl(from, spec) {
    const path = `${spec.replaceAll('::', '/')}.pm`
    const found = this.first([`lib/${path}`, path]) ?? this.ending(path, from)
    return found ? to(found) : NOTHING
  },
  lua(from, spec) {
    const path = spec.replaceAll('.', '/')
    const found = this.first([join(dirOf(from), `${path}.lua`), `${path}.lua`, `lua/${path}.lua`, `lua/${path}/init.lua`]) ?? this.ending(`${path}.lua`, from) ?? this.ending(`${path}/init.lua`, from)
    return found ? to(found) : NOTHING
  },
  zig(from, spec) {
    const found = spec.endsWith('.zig') ? this.first([join(dirOf(from), spec)]) : null
    return found ? to(found) : spec.endsWith('.zig') ? LOST : NOTHING
  },

  css(from, raw) {
    if (/^(https?:|data:|sass:)/.test(raw)) return NOTHING
    const spec = raw.replace(/^~/, '')
    const at = raw.startsWith('~') ? null : join(dirOf(from), spec)
    const look = (path) => {
      if (path === null) return null
      const part = `${dirOf(path) ? `${dirOf(path)}/` : ''}_${baseOf(path)}`
      return this.first([path, ...['.css', '.scss', '.sass', '.less'].map((end) => path + end), part, `${part}.scss`, `${part}.sass`, `${path}/_index.scss`, `${path}/index.scss`, `${path}/_index.sass`, `${path}/index.css`])
    }
    const found = look(at)
    if (found) return to(found)
    return /^\.{1,2}\//.test(raw) ? missing(at, spec) : WAYS.js.call(this, from, spec, null, look)
  },
  html(from, spec) {
    if (/^(https?:|data:|\/\/|\{|<)/.test(spec)) return NOTHING
    const path = spec.replace(/[?#].*$/, '')
    const root = this.above('npm', from)?.[0] ?? ''
    const found = this.first([join(dirOf(from), path), ...(spec.startsWith('/') ? [join(root, path), join(root, `public${path}`), path.slice(1)] : [])])
    return found ? to(found) : /^\.{1,2}\//.test(spec) ? LOST : NOTHING
  },
  sh(from, spec) {
    return this.named(from, spec)
  },
  proto(from, spec) {
    if (spec.startsWith('google/')) return NOTHING
    const found = this.first([join(dirOf(from), spec), spec]) ?? this.ending(spec, from)
    return found ? to(found) : LOST
  },
  tf(from, spec) {
    const path = join(dirOf(from), spec)
    return path !== null && this.folders.has(path) ? to(path) : LOST
  },
  // path is what is left: an import that is a path from the file.
  path(from, spec) {
    const path = join(dirOf(from), spec)
    const found = path !== null && this.first([path])
    return found ? to(found) : NOTHING
  },
}

const PAUSE = 4_000 // files, after which others may have their turn

// spokenOf is how a class of Ruby is called where it is used, [Order::Line]; undefined where one word says it, :lines.
const spokenOf = (spec) => /(?:^|[\s:])([A-Z][\w:]*)$/.exec(spec)?.slice(1)

// linksOf leads every use of every file somewhere, in steps between which one can do something else. In the end it has
//   links: [{from, to, at: [[line, kind, names]]}]   one for each pair, to a file or a folder
//   outside: Map(name -> {kind, name, at: [[path, line, kind]]})
//   lost: [[path, line, spec]]
export function* linksOf(finder, files) {
  const links = new Map()
  const outside = new Map()
  const lost = []
  const link = (from, to, at) => {
    // A file uses its own folder or one over it only in the way that everything in it does.
    if (to === from || to === '' || from.startsWith(`${to}/`)) return
    const key = `${from}\n${to}`
    if (links.has(key)) links.get(key).at.push(at)
    else links.set(key, { from, to, at: [at] })
  }
  for (const [i, from] of files.entries()) {
    if (i && i % PAUSE === 0) yield
    for (const use of finder.facts.get(from)?.uses ?? []) {
      const [line, spec, said = '', names] = use
      const found = finder.find(from, use)
      for (const path of found.to ?? []) {
        // What Ruby finds by its name runs like what it requires, and so does what answers an address, and a page that is
        // shown; the files of one folder are at home with each other.
        const kind = said === 'view' || said === 'by' ? '' : said !== 'const' ? said : dirOf(path) === dirOf(from) ? 'near' : ''
        const some = found.by?.(path) ?? names ?? (said === 'const' ? spokenOf(spec) : undefined)
        link(from, path, some?.length ? [line, kind, some] : [line, kind])
      }
      if (found.out) {
        const id = `${found.out.kind}:${found.out.name}`
        if (!outside.has(id)) outside.set(id, { ...found.out, at: [] })
        outside.get(id).at.push([from, line, said === 'const' ? '' : said])
      }
      if (found.lost) lost.push([from, line, spec])
    }
    for (const { line, name, to } of finder.words(from)) link(from, to, [line, '', [name]])
  }
  return { links: [...links.values()], outside, lost }
}

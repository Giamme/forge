// resolve.js: where an import leads: to a file or a folder of the project, to a package outside it, or nowhere the
// scan can see. Each language has its own way to name a file; what a project's manifests say comes first, then the
// places where such projects keep their code.
import { packageOf } from './outside.js'
import { languageOf } from './languages.js'

export const dirOf = (path) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '')
export const baseOf = (path) => path.slice(path.lastIndexOf('/') + 1)
const stemOf = (path) => baseOf(path).replace(/\.[^.]+$/, '')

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
const to = (...paths) => ({ to: [...new Set(paths)] })
const FAMILY = { ts: 'js', vue: 'js', svelte: 'js', astro: 'js', kt: 'java', scala: 'java', groovy: 'java', cpp: 'c', objc: 'c' }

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

  // once works something out on its first use: most projects need the tables of one or two languages.
  once(name, make) {
    if (!this.kept.has(name)) this.kept.set(name, make())
    return this.kept.get(name)
  }
  kind(kind) {
    return this.once(`kind ${kind}`, () => [...this.manifests].filter(([, said]) => said.kind === kind).map(([path, said]) => [dirOf(path), said, path]))
  }
  // above is the nearest manifest of a kind that stands in a file's folder or over it.
  above(kind, path) {
    const all = this.once(`above ${kind}`, () => new Map(this.kind(kind).map((one) => [one[0], one])))
    for (const folder of up(dirOf(path))) if (all.has(folder)) return all.get(folder)
    return null
  }
  // ending finds the file whose path ends so, nearest to the one that asks.
  ending(path, from, fits = () => true) {
    const found = (this.byName.get(baseOf(path)) ?? []).filter((one) => (one === path || one.endsWith(`/${path}`)) && fits(one) && one !== from)
    return found.sort((a, b) => near(b, from) - near(a, from) || a.length - b.length)[0] ?? null
  }
  first(paths) {
    return paths.find((path) => path !== null && this.paths.has(path)) ?? null
  }

  find(from, use) {
    const language = languageOf(from)
    const [, spec, kind = ''] = use
    if (kind === 'name') return this.named(from, spec)
    const said = this.alias(spec)
    if (said) {
      const found = this.script(said) ?? this.first([said, `${said}.py`, `${said}/__init__.py`]) ?? (this.folders.has(said) ? said : null)
      if (found) return to(found)
    }
    return (WAYS[FAMILY[language] ?? language] ?? WAYS.path).call(this, from, spec, use)
  }

  alias(spec) {
    const bare = spec.replace(/^(\.{1,2}\/)+/, '')
    const [start, folder] = this.aliases.find(([begin]) => bare.startsWith(begin) || spec.startsWith(begin)) ?? []
    return start === undefined ? null : join(folder, (bare.startsWith(start) ? bare : spec).slice(start.length))
  }

  // named is a file another one runs or reads by its name, in a string.
  named(from, spec) {
    const path = spec.replace(/^.*[$}{)]\w*\//, '').replace(/^(\.{0,2}\/)+/, '')
    const exact = this.first([join(dirOf(from), spec.replace(/^\//, '')), path])
    // A name such as main.py stands in many folders and says little: only one that few files can have is looked for.
    const found = exact ?? (/\/|\w[-_]\w/.test(path) ? this.ending(path, from) : null)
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
    for (const end of ends) if (this.paths.has(`${path}/index${end}`)) return `${path}/index${end}`
    return null
  }

  outside(kind, spec, from) {
    const needs = {}
    const family = { npm: 'npm', py: 'py', go: 'go', crate: 'cargo', cs: 'cs' }[kind]
    for (const [folder, said] of family ? this.kind(family) : []) if (!folder || from.startsWith(`${folder}/`)) Object.assign(needs, said.needs)
    const found = packageOf(kind, spec, needs)
    return found ? { out: found } : NOTHING
  }

  // ---- packages of npm

  // members are the project's own packages by name: a workspace imports them as it would any other.
  members() {
    return this.once('members', () => new Map(this.kind('npm').filter(([, said]) => said.name).map(([folder, said]) => [said.name, [folder, said]])))
  }
  member(name, rest) {
    const [folder, said] = this.members().get(name)
    const listed = rest ? this.pattern(said.exports ?? {}, `./${rest}`) : (said.exports?.['.'] ?? [])
    const tries = [...listed, ...(rest ? [rest, `src/${rest}`] : [said.entry, 'src/index', 'index', 'src/main', 'lib/index'])].filter(Boolean)
    for (const one of tries) {
      const path = join(folder, one)
      // What it exports is often built: the source of dist/x.js is src/x.ts.
      const source = join(folder, one.replace(/^\.\//, '').replace(/^(dist|build|lib|out|esm|cjs|es)\/((esm|cjs|es|types)\/)?/, 'src/').replace(/(\.d)?\.[mc]?[jt]sx?$/, ''))
      const found = this.script(path) ?? this.script(source)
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
  // configs are what the tsconfig files over a folder say, with those they extend.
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
  nearest(paths, from) {
    return paths && [...paths].sort((a, b) => near(b, from) - near(a, from) || a.length - b.length)[0]
  }
  // folderOf is the folder most of some files stand in.
  folderOf(paths, from) {
    const count = new Map()
    for (const path of paths) count.set(dirOf(path), (count.get(dirOf(path)) ?? 0) + 1)
    return [...count].sort((a, b) => b[1] - a[1] || near(`${b[0]}/x`, from) - near(`${a[0]}/x`, from))[0][0]
  }
}

// ---- one way for each family of languages; `this` is the finder

const WAYS = {
  js(from, raw) {
    const spec = raw.replace(/^[\w-]+!/, '').replace(/[?#](?!\/)[^/]*$/, (tail) => (raw.startsWith('#') && tail.length === raw.length ? tail : ''))
    if (/^https?:\/\//.test(spec)) return NOTHING
    if (/^\.\.?(\/|$)/.test(spec)) {
      const path = join(dirOf(from), spec)
      const found = this.script(path)
      return found ? to(found) : path !== null && this.folders.has(path) ? to(path) : LOST
    }
    const pack = this.above('npm', from)
    const root = pack?.[0] ?? ''
    if (spec.startsWith('/')) {
      const found = [root, '', join(root, 'public'), join(root, 'src'), dirOf(from)].map((folder) => this.script(join(folder, spec))).find(Boolean)
      return found ? to(found) : LOST
    }
    if (spec.startsWith('#') && pack?.[1].imports) {
      const found = this.pattern(pack[1].imports, spec).map((path) => this.script(join(root, path))).find(Boolean)
      if (found) return to(found)
    }
    for (const { map, at, base } of this.configs(dirOf(from))) {
      const tries = map ? this.pattern(map, spec).map((path) => join(at, path)) : [join(base, spec)]
      const found = tries.map((path) => this.script(path)).find(Boolean)
      if (found) return to(found)
    }
    const [, name, rest] = /^((?:@[^/]+\/)?[^/]+)\/?(.*)$/.exec(spec) ?? []
    if (name && this.members().has(name)) return to(this.member(name, rest))
    const short = /^(@|~|@@|\$lib|\$)\//.exec(spec)
    if (short) {
      const tail = spec.slice(short[0].length)
      const found = [...new Set([root, ''])].flatMap((one) => [join(one, short[1] === '$lib' ? 'src/lib' : 'src'), one, join(one, 'app')]).map((folder) => this.script(join(folder, tail))).find(Boolean)
      return found ? to(found) : LOST
    }
    if (rest && !pack?.[1].needs[name]) {
      const found = [root, join(root, 'src')].map((folder) => this.script(join(folder, spec))).find(Boolean)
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
    const [name, root] = modules.find(([one]) => spec === one || spec.startsWith(`${one}/`)) ?? []
    if (name === undefined) return this.outside('go', spec, from)
    const folder = join(root, spec.slice(name.length))
    if (!this.folders.has(folder)) return LOST
    const defined = this.once(`go ${folder}`, () => {
      const map = new Map()
      for (const [path, said] of this.facts) if (dirOf(path) === folder && path.endsWith('.go')) for (const [, one] of said.names) if (!map.has(one)) map.set(one, path)
      return map
    })
    const files = [...new Set((names ?? []).map((one) => defined.get(one)).filter(Boolean))]
    return files.length ? { to: files, by: (path) => names.filter((one) => defined.get(one) === path) } : to(folder)
  },

  rs(from, spec) {
    const crates = this.once('crates', () => new Map(this.kind('cargo').filter(([, said]) => said.name).map(([folder, said]) => [said.name.replaceAll('-', '_'), [folder, said]])))
    const top = (root) => this.first([join(root, 'lib.rs'), join(root, 'main.rs')])
    // The longest beginning of a path that is a module's file.
    const module = (root, steps) => {
      for (let n = steps.length; n > 0; n--) {
        const path = join(root, steps.slice(0, n).join('/'))
        const found = this.first([`${path}.rs`, `${path}/mod.rs`])
        if (found) return found
      }
      return null
    }
    // A module's own folder: that of mod.rs, lib.rs and main.rs, or the one named like the file.
    const own = /(^|\/)(mod|lib|main)\.rs$/.test(from) ? dirOf(from) : from.replace(/\.rs$/, '')
    const steps = spec.replace(/^::/, '').split('::').filter((step) => step && step !== '*')
    if (steps[0] === 'crate') {
      const root = this.once(`crate ${dirOf(from)}`, () => up(dirOf(from)).find((folder) => top(folder)) ?? dirOf(from))
      const found = module(root, steps.slice(1)) ?? top(root)
      return found ? to(found) : LOST
    }
    if (steps[0] === 'self' || steps[0] === 'super') {
      let at = own
      let rest = steps
      while (rest[0] === 'self' || rest[0] === 'super') {
        if (rest[0] === 'super') at = dirOf(at)
        rest = rest.slice(1)
      }
      const found = module(at, rest) ?? this.first([`${at}.rs`, `${at}/mod.rs`]) ?? top(at)
      return found ? to(found) : NOTHING
    }
    if (crates.has(steps[0])) {
      const [at, said] = crates.get(steps[0])
      const root = join(at, 'src')
      const found = module(root, steps.slice(1)) ?? this.first([said.at && join(at, said.at)].filter(Boolean)) ?? top(root)
      return found ? to(found) : to(at)
    }
    const beside = module(own, steps)
    return beside && beside !== from ? to(beside) : this.outside('crate', spec, from)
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

  cs(from, spec) {
    const { names, spaces } = this.called(['cs'])
    const all = spaces.get(spec)
    // A file is in its own namespace anyway.
    if (all) return all.has(from) ? NOTHING : to(this.folderOf(all, from))
    if (names.has(spec)) return to(this.nearest(names.get(spec), from))
    return [...spaces.keys()].some((name) => name.startsWith(`${spec}.`)) ? NOTHING : this.outside('cs', spec, from)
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
      // Rails finds Billing::Invoice in billing/invoice.rb of any folder under app, or in lib.
      const path = spec.split('::').map((name) => name.replace(/([a-z\d])([A-Z])|([A-Z]+)([A-Z][a-z])/g, (_, a, b, c, d) => (a ? `${a}_${b}` : `${c}_${d}`)).toLowerCase())
      for (let n = path.length; n > 0; n--) {
        const want = `${path.slice(0, n).join('/')}.rb`
        const found = this.ending(want, from, (one) => /(^|\/)(app\/[^/]+(\/concerns)?|lib|packs\/[^/]+\/app\/[^/]+)\/$/.test(one.slice(0, -want.length)))
        if (found) return to(found)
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
    const own = [...this.folders].find((folder) => baseOf(folder) === spec)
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
    return found ? to(found) : LOST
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
    const part = (path) => path && [path, `${path}.css`, `${path}.scss`, `${path}.sass`, `${path}.less`, `${dirOf(path) ? `${dirOf(path)}/` : ''}_${baseOf(path)}.scss`, `${path}/_index.scss`, `${path}/index.scss`]
    const found = this.first(part(at) || [])
    if (found) return to(found)
    return /^\.{1,2}\//.test(raw) ? LOST : WAYS.js.call(this, from, spec)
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

// linksOf leads every use of every file somewhere. It answers
//   links: [{from, to, at: [[line, kind, names]]}]   one for each pair, to a file or a folder
//   outside: Map(name -> {kind, name, at: [[path, line, kind]]})
//   lost: [[path, line, spec]]
export function linksOf(finder, files) {
  const links = new Map()
  const outside = new Map()
  const lost = []
  for (const from of files) {
    for (const use of finder.facts.get(from)?.uses ?? []) {
      const [line, spec, kind = '', names] = use
      const found = finder.find(from, use)
      for (const path of found.to ?? []) {
        // A file uses its own folder or one over it only in the way that everything in it does.
        if (path === from || path === '' || from.startsWith(`${path}/`)) continue
        const key = `${from}\n${path}`
        const said = found.by?.(path) ?? names
        const at = said?.length ? [line, kind, said] : [line, kind]
        if (links.has(key)) links.get(key).at.push(at)
        else links.set(key, { from, to: path, at: [at] })
      }
      if (found.out) {
        const id = `${found.out.kind}:${found.out.name}`
        if (!outside.has(id)) outside.set(id, { ...found.out, at: [] })
        outside.get(id).at.push([from, line, kind])
      }
      if (found.lost) lost.push([from, line, spec])
    }
  }
  return { links: [...links.values()], outside, lost }
}

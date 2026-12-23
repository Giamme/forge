// manifests.js: what a project's own files say of its packages: their names, where their code begins, what they need
// from outside, and what they are for. A file is read as the few lines a scan needs, not as its whole format.
//
// manifestOf(path, text) answers null for a file that is not one, or some of
//   { kind, name, about, needs: {package: version}, dev: [package] }   and by kind
//   npm: entry, exports, imports, members · ts: base, paths, up · go: module, moved · cargo: at, lib, bins, away
//   php: roots · cs: uses, usings · swift: targets · compose: services · bundler: ways, folders (lang/bundler.js)
//   readme, paper: parts, {path: [line, what it says of it]}
import { bare } from './bare.js'
import { bundler } from './lang/bundler.js'
import { listed, readme } from './papers.js'

const nameOf = (path) => path.slice(path.lastIndexOf('/') + 1)

// ---- the small readers

// json reads JSON as tsconfig.json has it, with comments and commas at the end; null when it is broken.
export function json(text) {
  for (const take of [() => text, () => bare(text, 'slashes').replace(/,(\s*[}\]])/g, '$1')]) {
    try {
      return JSON.parse(take())
    } catch {
      // the next way, or none
    }
  }
  return null
}

// toml answers {section: {key: value}}, values as strings, arrays of strings and flat inline tables: git.workspace = true
// is one of those too, written in another way.
export function toml(text) {
  const out = { '': {} }
  let section = out['']
  const clean = bare(text, 'hash')
  const value = (raw) => {
    const said = raw.trim()
    if (said.startsWith('{')) return Object.fromEntries([...said.matchAll(/([\w-]+)\s*=\s*("[^"]*"|'[^']*'|\[[^\]]*\]|[\w.]+)/g)].map(([, key, one]) => [key, value(one)]))
    if (said.startsWith('[')) return [...said.matchAll(/"([^"\n]*)"|'([^'\n]*)'/g)].map((m) => m[1] ?? m[2])
    return said.replace(/^(['"]{1,3})([\s\S]*)\1$/, '$2')
  }
  const pattern = /^[ \t]*\[\[?\s*([^\]\n]+?)\s*\]\]?|^[ \t]*("[^"\n]+"|'[^'\n]+'|[\w.-]+)[ \t]*=[ \t]*(\{[^\n]*|\[(?:"[^"\n]*"|'[^'\n]*'|[^\]"'])*\]|[^\n]*)/gm
  for (const [, head, key, raw] of clean.matchAll(pattern)) {
    if (head) section = out[head.replace(/["']/g, '')] ??= {}
    else {
      const [, own, inner] = /^([\w-]+)\.([\w-]+)$/.exec(key) ?? []
      if (inner && typeof (section[own] ?? {}) === 'object') (section[own] ??= {})[inner] = value(raw)
      else section[key.replace(/^["']|["']$/g, '')] = value(raw)
    }
  }
  return out
}

// yaml answers maps inside maps by their indents, and lists of plain words; enough for pubspec and compose files.
export function yaml(text) {
  const root = {}
  const open = [{ deep: -1, at: root }]
  for (const line of text.split('\n')) {
    const said = line.replace(/(^|\s)#.*$/, '')
    if (!said.trim()) continue
    const deep = said.search(/\S/)
    const item = /^\s*-\s+(.*)$/.exec(said)
    while (open.length > 1 && open[open.length - 1].deep >= deep + (item ? 1 : 0)) open.pop()
    const top = open[open.length - 1]
    if (item) {
      if (top.key !== undefined) {
        if (!Array.isArray(top.of[top.key])) top.of[top.key] = []
        top.of[top.key].push(plain(item[1]))
      }
      continue
    }
    const pair = /^\s*("[^"]+"|'[^']+'|[^\s:][^:]*?)\s*:(?:\s+(.*))?$/.exec(said)
    if (!pair || Array.isArray(top.at)) continue
    const key = plain(pair[1])
    if (pair[2]?.trim()) top.at[key] = /^\[.*\]$/.test(pair[2].trim()) ? pair[2].trim().slice(1, -1).split(',').map(plain) : plain(pair[2])
    else {
      top.at[key] = {}
      open.push({ deep, at: top.at[key], of: top.at, key })
    }
  }
  return root
}
const plain = (word) => word.trim().replace(/^(['"])([\s\S]*)\1$/, '$2')

const words = (value) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, 400) : '')
const versions = (map) => Object.fromEntries(Object.entries(map ?? {}).map(([name, said]) => [name, typeof said === 'string' ? said : said?.version ?? (said?.path ? `path:${said.path}` : '*')]))

// ---- one reader for each kind

function npm(text) {
  const said = json(text)
  if (!said || typeof said !== 'object') return null
  const members = Array.isArray(said.workspaces) ? said.workspaces : said.workspaces?.packages
  const entry = [said.source, said.module, said.main, said.types].find((one) => typeof one === 'string')
  return {
    kind: 'npm',
    name: words(said.name),
    about: words(said.description),
    needs: versions({ ...said.dependencies, ...said.peerDependencies, ...said.optionalDependencies }),
    dev: Object.keys(said.devDependencies ?? {}),
    ...(entry && { entry }),
    ...(said.exports && { exports: flat(said.exports) }),
    ...(said.imports && { imports: flat(said.imports) }),
    ...(members?.length && { members: members.filter((one) => typeof one === 'string') }),
    ...(said.bin && { bins: typeof said.bin === 'string' ? [said.bin] : Object.values(said.bin) }),
  }
}

// flat gives each name of an exports or imports map the files it may lead to, whatever the condition.
function flat(map) {
  const files = (one) => (typeof one === 'string' ? [one] : Array.isArray(one) ? one.flatMap(files) : one && typeof one === 'object' ? Object.values(one).flatMap(files) : [])
  if (typeof map === 'string' || Array.isArray(map) || !Object.keys(map).some((key) => /^[.#]/.test(key))) return { '.': [...new Set(files(map))] }
  return Object.fromEntries(Object.entries(map).map(([key, one]) => [key, [...new Set(files(one))]]))
}

function ts(text) {
  const said = json(text)
  if (!said) return null
  const up = [said.extends].flat().filter((one) => typeof one === 'string')
  const { baseUrl: base, paths } = said.compilerOptions ?? {}
  return { kind: 'ts', ...(base && { base }), ...(paths && { paths }), ...(up.length && { up }) }
}

function gomod(text) {
  const clean = text.replace(/\/\/[^\n]*/g, '')
  const needs = {}
  for (const [, path, version] of clean.matchAll(/^\s*(?:require\s+)?([\w.-]+\.[\w.-]+\/[^\s]+|[\w.-]+\.[\w-]+)\s+(v[^\s]+)/gm)) needs[path] = version
  const moved = Object.fromEntries([...clean.matchAll(/^\s*(?:replace\s+)?(\S+)(?:\s+v\S+)?\s*=>\s*(\.\S*)/gm)].map(([, from, to]) => [from, to]))
  return { kind: 'go', module: /^\s*module\s+"?([^\s"]+)/m.exec(clean)?.[1] ?? '', needs, ...(Object.keys(moved).length && { moved }) }
}

function cargo(text) {
  const said = toml(text)
  const needs = {}
  const dev = []
  const away = []
  for (const [section, map] of Object.entries(said)) {
    const [, own] = /(?:^|[.-])dependencies(?:\.(.+))?$/.exec(section) ?? [null, null]
    if (own !== null) for (const [name, from] of Object.entries(own ? { [own]: map } : map)) if (from?.git && !from.path) away.push(name.replaceAll('-', '_'))
    if (/(^|\.)(dev|build)-dependencies$/.test(section)) dev.push(...Object.keys(map))
    else if (/(^|\.)dependencies$/.test(section)) Object.assign(needs, versions(map))
    else if (/(^|\.)dependencies\./.test(section)) needs[section.split('dependencies.')[1]] = versions({ it: map }).it
  }
  return { kind: 'cargo', name: words(said.package?.name), about: words(said.package?.description), needs, dev, ...(said.lib?.path && { at: said.lib.path }), ...(said.lib?.name && { lib: said.lib.name }), ...(said.bin?.path && { bins: [said.bin.path] }), ...(away.length && { away }) }
}

const pyName = (line) => /^\s*([\w][\w.-]*)(?:\[[^\]]*\])?\s*([^;#]*)/.exec(line)
function pyNeeds(lines) {
  const needs = {}
  for (const line of lines) {
    const found = pyName(line)
    if (found && !/^\s*(-|https?:)/.test(line)) needs[found[1]] = found[2].trim() || '*'
  }
  return needs
}
function pyproject(text) {
  const said = toml(text)
  const poetry = said['tool.poetry'] ?? {}
  const old = { ...said['tool.poetry.dependencies'] }
  delete old.python // the language itself
  return { kind: 'py', name: words(said.project?.name ?? poetry.name), about: words(said.project?.description ?? poetry.description), needs: { ...pyNeeds([said.project?.dependencies ?? []].flat()), ...versions(old) } }
}
function setup(text) {
  const clean = bare(text, 'hash')
  const needs = /install_requires\s*=\s*\[([^\]]*)\]/.exec(clean)?.[1] ?? /install_requires\s*=\s*\n((?:[ \t]+[^\n]+\n?)+)/.exec(clean)?.[1] ?? ''
  const one = (key) => words(new RegExp(`(?:^|[\\s(,])${key}\\s*=\\s*(?:['"]([^'"\\n]+)['"]|([^\\n,()'"]+))`, 'm').exec(clean)?.slice(1).find(Boolean) ?? '')
  return { kind: 'py', name: one('name'), about: one('description'), needs: pyNeeds(needs.split(/[\n,]/).map(plain)) }
}

function composer(text) {
  const said = json(text)
  if (!said) return null
  const roots = {}
  for (const map of [said.autoload?.['psr-4'], said['autoload-dev']?.['psr-4']]) for (const [prefix, folder] of Object.entries(map ?? {})) roots[prefix] = [folder].flat()[0]
  const needs = Object.fromEntries(Object.entries(said.require ?? {}).filter(([name]) => name.includes('/')))
  return { kind: 'php', name: words(said.name), about: words(said.description), needs, roots }
}

function pubspec(text) {
  const said = yaml(text)
  return { kind: 'dart', name: words(said.name), about: words(said.description), needs: Object.fromEntries(Object.entries(said.dependencies ?? {}).map(([name, one]) => [name, typeof one === 'string' ? one : '*'])) }
}

function csproj(text) {
  const many = (pattern) => [...text.matchAll(pattern)].map((m) => m[1])
  const usings = many(/<Using\s+[^>]*Include="([^"]+)"/g)
  return {
    kind: 'cs',
    name: '',
    about: words(/<Description>([^<]*)/.exec(text)?.[1]),
    needs: Object.fromEntries([...text.matchAll(/<PackageReference\s+[^>]*Include="([^"]+)"(?:[^>]*Version="([^"]+)")?/g)].map(([, name, version]) => [name, version ?? '*'])),
    uses: many(/<ProjectReference\s+[^>]*Include="([^"]+)"/g).map((path) => path.replaceAll('\\', '/')),
    ...(usings.length && { usings }),
  }
}

function mix(text) {
  const needs = Object.fromEntries([...text.matchAll(/\{:(\w+),\s*(?:"([^"]+)")?/g)].map(([, name, version]) => [name, version ?? '*']))
  return { kind: 'ex', name: /\bapp:\s*:(\w+)/.exec(text)?.[1] ?? '', about: words(/\bdescription:\s*"([^"]+)"/.exec(text)?.[1]), needs }
}

function swift(text) {
  const targets = {}
  for (const [, name, more] of text.matchAll(/\.(?:executableTarget|target|testTarget)\(\s*name:\s*"([^"]+)"([\s\S]{0,400}?)(?=\.(?:executableTarget|target|testTarget)\(|\n\s*\]\s*\)?\s*$)/g)) targets[name] = /\bpath:\s*"([^"]+)"/.exec(more)?.[1] ?? ''
  return { kind: 'swift', name: /\bPackage\(\s*name:\s*"([^"]+)"/.exec(text)?.[1] ?? '', about: '', needs: {}, targets }
}

function pom(text) {
  const own = text.replace(/<(parent|dependencies|dependencyManagement|build|profiles)>[\s\S]*?<\/\1>/g, '')
  const tag = (name, from = own) => new RegExp(`<${name}>\\s*([^<]*?)\\s*</${name}>`).exec(from)?.[1] ?? ''
  const needs = Object.fromEntries([...text.matchAll(/<dependency>([\s\S]*?)<\/dependency>/g)].filter(([, one]) => tag('scope', one) !== 'test').map(([, one]) => [`${tag('groupId', one)}:${tag('artifactId', one)}`, tag('version', one) || '*']))
  return { kind: 'jvm', name: tag('artifactId'), about: words(tag('description')), needs }
}
function gradle(text) {
  const needs = {}
  for (const [, , group, name, version] of bare(text, 'slashes').matchAll(/\b(api|implementation|compileOnly|runtimeOnly)\s*\(?\s*(?:platform\()?['"]([\w.-]+):([\w.-]+)(?::([^'"]+))?['"]/g)) needs[`${group}:${name}`] = version ?? '*'
  return { kind: 'jvm', name: '', about: words(/^\s*description\s*=\s*['"]([^'"\n]+)/m.exec(text)?.[1]), needs }
}

function gems(text) {
  const needs = Object.fromEntries([...bare(text, 'hash').matchAll(/^\s*(?:gem|\w+\.add_(?:runtime_)?dependency)\s*\(?\s*['"]([\w-]+)['"](?:\s*,\s*['"]([^'"\n]+)['"])?/gm)].map(([, name, version]) => [name, version ?? '*']))
  const one = (key) => words(new RegExp(`\\.${key}\\s*=\\s*['"]([^'"\\n]+)`).exec(text)?.[1])
  return { kind: 'ruby', name: one('name'), about: one('summary') || one('description'), needs }
}

// compose tells the services that run side by side: what each is built from or which image it is, and what it waits for.
function compose(text) {
  const services = {}
  for (const [name, one] of Object.entries(yaml(text).services ?? {})) {
    if (!one || typeof one !== 'object') continue
    const build = typeof one.build === 'string' ? one.build : one.build?.context
    services[name] = {
      ...(build && { build }),
      ...(typeof one.image === 'string' && { image: one.image }),
      after: Array.isArray(one.depends_on) ? one.depends_on : Object.keys(one.depends_on ?? {}),
    }
  }
  return Object.keys(services).length ? { kind: 'compose', services } : null
}

// parts is what a paper says of the folders and files it names.
function parts(text) {
  const all = listed(text)
  return Object.keys(all).length ? { parts: all } : null
}

const KINDS = [
  [/^package\.json$/, npm],
  [/^(tsconfig|jsconfig)([.-][\w.-]+)?\.json$/, ts],
  [/^(?:(?:vite|vitest|vue|webpack|rspack|rsbuild|rollup|svelte|astro|nuxt|next|quasar|craco|metro|babel)(?:\.[\w-]+)+\.[cm]?[jt]s|\.babelrc(?:\.\w+)?|config-overrides\.js)$/, bundler],
  [/^go\.mod$/, gomod],
  [/^Cargo\.toml$/, cargo],
  [/^pyproject\.toml$/, pyproject],
  [/^setup\.(py|cfg)$/, setup],
  [/^requirements\.txt$/, (text) => ({ kind: 'py', name: '', about: '', needs: pyNeeds(text.split('\n')) })],
  [/^composer\.json$/, composer],
  [/^pubspec\.yaml$/, pubspec],
  [/\.(cs|fs|vb)proj$/, csproj],
  [/^mix\.exs$/, mix],
  [/^Package\.swift$/, swift],
  [/^pom\.xml$/, pom],
  [/^build\.gradle(\.kts)?$/, gradle],
  [/^Gemfile$|\.gemspec$/, gems],
  [/^(docker-)?compose([.-][\w-]+)?\.ya?ml$/, compose],
  [/^readme(\.(md|markdown|txt))?$/i, (text) => ({ kind: 'readme', about: readme(text), ...parts(text) })],
  [/^(architecture|agents|claude|contributing)\.(md|markdown)$/i, (text) => ({ kind: 'paper', ...parts(text) })],
]

export const isManifest = (path) => KINDS.some(([pattern]) => pattern.test(nameOf(path)))
// isPaper is one that is written for people, or for an AI: a README and the like.
export const isPaper = (path) => /^((readme|architecture|agents|claude|contributing)\.(md|markdown)|readme(\.txt)?)$/i.test(nameOf(path))

export function manifestOf(path, text) {
  const read = KINDS.find(([pattern]) => pattern.test(nameOf(path)))?.[1]
  try {
    return read ? read(text) : null
  } catch {
    // A file no program could read either says nothing.
    return null
  }
}

// pages.js: addresses that no file says of itself, because a framework takes them from the names of its files and
// folders: the pages and endpoints of Next.js, SvelteKit, Nuxt, Astro, Remix and Expo, and the commands of Django.
import { languageOf } from './languages.js'

const VERBS = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/
const bare = (path) => path.replace(/\.[^./]+$/, '')

// step writes one folder or file as an address has it: [id] is :id, [...all] a star, (group) and @slot nothing.
function step(name) {
  if (/^\(.*\)$/.test(name) || name.startsWith('@') || name === 'index') return ''
  if (/^\[{1,2}\.\.\./.test(name) || name === '$') return '*'
  return name
    .replace(/^\(\.+\)/, '')
    .replace(/\[{1,2}([\w-]+)(=\w+)?\]{1,2}/g, ':$1')
    .replace(/^\$(\w+)$/, ':$1')
}
const address = (path) => `/${path.split('/').map(step).filter(Boolean).join('/')}`

// Each framework: the package that tells it is there, the folder it reads, and what a file under that folder is:
// {page} an address a person opens, {route: verb} one a program asks, {routes} one that answers the verbs it exports.
const FRAMEWORKS = [
  {
    asks: ['next'],
    folder: /^(?:src\/)?(app|pages)\//,
    look(rest, [, kind]) {
      if (kind === 'app') {
        const [, at, name] = /^(?:(.*)\/)?(page|route)\.(?:[jt]sx?|mdx?)$/.exec(rest) ?? []
        // A page that stands in for another while somebody moves inside the app has the address of that one.
        return !name || /(^|\/)_/.test(at ?? '') || /(^|\/)\(\.+\)/.test(at ?? '') ? null : name === 'page' ? { page: address(at ?? '') } : { routes: address(at ?? '') }
      }
      if (!/\.(?:[jt]sx?|mdx?)$/.test(rest) || /(^|\/)_(app|document|error|middleware)\./.test(rest)) return null
      return rest.startsWith('api/') ? { route: 'ANY', at: address(bare(rest)) } : { page: address(bare(rest)) }
    },
  },
  {
    asks: ['@sveltejs/kit'],
    folder: /^src\/routes\//,
    look(rest) {
      const [, at = '', name] = /^(?:(.*)\/)?\+(page|server)\.(?:svelte|[jt]s)$/.exec(rest) ?? []
      return name === 'page' && rest.endsWith('.svelte') ? { page: address(at) } : name === 'server' ? { routes: address(at) } : null
    },
  },
  {
    asks: ['nuxt', 'nuxt3'],
    folder: /^(?:app\/)?(pages|server\/api|server\/routes)\//,
    look(rest, [, kind]) {
      if (kind === 'pages') return rest.endsWith('.vue') ? { page: address(bare(rest)) } : null
      const [, at, verb = 'any'] = /^(.*?)(?:\.(get|post|put|patch|delete))?\.[jt]s$/.exec(rest) ?? []
      return at === undefined ? null : { route: verb.toUpperCase(), at: `${kind === 'server/api' ? '/api' : ''}${address(at)}` }
    },
  },
  {
    asks: ['astro'],
    folder: /^src\/pages\//,
    look: (rest) => (/(^|\/)_/.test(rest) ? null : /\.(astro|mdx?|html)$/.test(rest) ? { page: address(bare(rest)) } : /\.[jt]s$/.test(rest) ? { routes: address(bare(bare(rest))) } : null),
  },
  {
    asks: ['@remix-run/react', '@remix-run/node', '@react-router/dev'],
    folder: /^app\/routes\//,
    look(rest) {
      if (!/\.[jt]sx?$/.test(rest)) return null
      const [first, ...more] = bare(rest).split('/')
      if (more.length && !/^(route|index|_index)$/.test(more.join('/'))) return null
      const steps = first.split(/\.(?![^[]*\])/).filter((name) => !name.startsWith('_')).map((name) => name.replace(/_$/, '').replace(/^\((.*)\)$/, '$1').replace(/^\[(.*)\]$/, '$1'))
      return { page: `/${steps.map((name) => (name === '$' ? '*' : name.replace(/^\$/, ':'))).filter(Boolean).join('/')}` }
    },
  },
  {
    asks: ['expo-router'],
    folder: /^(?:src\/)?app\//,
    look: (rest) => (!/\.[jt]sx?$/.test(rest) || /(^|\/)[_+]/.test(rest) ? null : { page: address(bare(rest)) }),
  },
]

// pagesOf answers what to add to the files' own offers: Map(path -> [[line, kind, text]]).
export function pagesOf({ facts, finder }) {
  const out = new Map()
  const known = new Map() // the folder of a manifest to the frameworks it asks for
  const frameworks = ([folder, said]) => {
    if (!known.has(folder)) known.set(folder, FRAMEWORKS.filter(({ asks }) => asks.some((name) => name in said.needs || said.dev.includes(name))))
    return known.get(folder)
  }
  const add = (path, offers) => {
    const said = facts.get(path)
    const fresh = offers.filter(([, kind, text]) => !said.offers.some((one) => one[1] === kind && one[2] === text))
    if (fresh.length) out.set(path, fresh)
  }
  for (const [path, said] of facts) {
    const language = languageOf(path)
    const command = language === 'py' && /(?:^|\/)management\/commands\/([a-z]\w*)\.py$/.exec(path)?.[1]
    if (command) add(path, [[1, 'command', command]])
    if (!['ts', 'js', 'vue', 'svelte', 'astro', 'html'].includes(language)) continue
    const pack = finder.above('npm', path)
    if (!pack) continue
    const rest = pack[0] ? path.slice(pack[0].length + 1) : path
    for (const { folder, look } of frameworks(pack)) {
      const at = folder.exec(rest)
      const found = at && look(rest.slice(at[0].length), at)
      if (!found) continue
      const line = said.names[0]?.[0] ?? 1
      if (found.page !== undefined) add(path, [[line, 'page', found.page]])
      else if (found.route) add(path, [[line, 'route', `${found.route} ${found.at}`]])
      else {
        const verbs = said.names.filter(([, name]) => VERBS.test(name))
        if (verbs.length) add(path, verbs.map(([on, name]) => [on, 'route', `${name} ${found.routes}`]))
      }
      break
    }
  }
  return out
}

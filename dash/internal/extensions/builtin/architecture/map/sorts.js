// sorts.js: what sort of part one is, guessed from what is in it: a page, a server, data, a tool of the command line.
// It gives a part its icon before anybody has said a word about it.
import { isMarkup, LANGUAGES } from '../read/languages.js'

// [sort, the icon of the kit, words of the name]
const NAMES = [
  ['tests', 'flask-conical', /^(tests?|specs?|e2e|__tests__|fixtures|testing|testdata)$/i],
  ['docs', 'book-open', /^(docs?|documentation|guides?|examples?|site|website|blog|pages)$/i],
  ['data', 'database', /^(db|database|data|store|stores|storage|models?|entities|schema|migrations?|repositor(y|ies)|persistence|dao|prisma)$/i],
  ['server', 'server', /^(api|server|backend|services?|routes?|handlers?|controllers?|endpoints?|http|rest|graphql|gateway|worker|workers|jobs|queue)$/i],
  ['ui', 'monitor', /^(web|ui|frontend|front|client|views?|components?|screens?|widgets?|www|dashboard|app|apps|templates?|layouts?|partials)$/i],
  ['auth', 'lock', /^(auth|authn|authz|security|identity|login|sessions?|permissions?|oauth|iam)$/i],
  ['cli', 'terminal', /^(cli|cmd|bin|commands?|scripts?|tools?|console)$/i],
  ['infra', 'cloud', /^(infra|infrastructure|deploy|deployment|terraform|k8s|kubernetes|helm|ops|docker|ci)$/i],
  ['look', 'palette', /^(styles?|css|themes?|theme|design|tokens|assets|static|public|images|icons)$/i],
  ['library', 'package', /^(lib|libs|pkg|packages|core|common|shared|utils?|helpers?|internal|kit|sdk|types|domain)$/i],
  ['talk', 'message', /^(mail|email|mailer|notifications?|notify|messages?|messaging|chat|events?|bus|webhooks?)$/i],
  ['money', 'tag', /^(billing|payments?|checkout|cart|orders?|invoices?|pricing|subscriptions?)$/i],
  ['settings', 'settings', /^(config|configs|settings|env|options|preferences)$/i],
  ['search', 'search', /^(search|index|indexer|query)$/i],
]
const ICONS = Object.fromEntries(NAMES.map(([sort, icon]) => [sort, icon]))

export function sortOf(atlas, id) {
  return atlas.once(`sort ${id}`, () => {
    const part = atlas.get(id)
    if (!part) return ''
    if (part.kind === 'file' || part.kind === 'thing') return ''
    const words = part.path.split('/').pop()
    for (const [sort, , pattern] of NAMES) if (pattern.test(words)) return sort
    // A folder of pages is one of pages, whatever word is in its name; but mail is mail.
    const [most] = Object.entries(part.languages).sort((a, b) => b[1] - a[1])[0] ?? []
    if (isMarkup(most) && most !== 'html' && !/mail/i.test(words)) return 'ui'
    for (const word of words.split(/[-_.]/)) for (const [sort, , pattern] of NAMES) if (pattern.test(word)) return sort
    // By what is in it.
    const count = { route: 0, table: 0, command: 0 }
    for (const path of atlas.under(id)) for (const [, kind] of (atlas.files.get(path)?.after ?? atlas.files.get(path)?.before)?.said.offers ?? []) if (kind in count) count[kind]++
    if (count.route >= 3) return 'server'
    if (count.table >= 3) return 'data'
    if (count.command >= 3) return 'cli'
    if (['vue', 'svelte', 'astro'].includes(most) || atlas.under(id).filter((path) => /\.[jt]sx$/.test(path)).length > part.files / 2) return 'ui'
    return { css: 'look', sql: 'data', prisma: 'data', sh: 'cli', tf: 'infra', html: 'docs', proto: 'talk' }[most] ?? 'library'
  })
}

// iconOf is what the map draws on a part nobody chose a picture for (view/pictures.js): that of its sort.
export function iconOf(atlas, id) {
  if (id === '') return 'boxes'
  const part = atlas.get(id)
  if (part?.outside) return SYSTEM_ICONS[part.sort] ?? 'cloud'
  if (part?.group) return 'group'
  if (part?.kind === 'thing') return iconOfThing(part.thing)
  return part?.kind === 'file' ? 'file-code' : (ICONS[sortOf(atlas, id)] ?? 'package')
}

// What is in a file, by its kind: [what one calls it, several of them, its icon].
export const THINGS = {
  function: ['function', 'functions', 'square-function'],
  method: ['method', 'methods', 'square-function'],
  component: ['component', 'components', 'component'],
  class: ['class', 'classes', 'box'],
  type: ['type', 'types', 'brackets'],
  types: ['types', 'types', 'brackets'],
  value: ['value', 'values', 'variable'],
  values: ['values', 'values', 'variable'],
  test: ['test', 'tests', 'flask-conical'],
  table: ['table', 'tables', 'table'],
  route: ['address', 'addresses', 'globe'],
  page: ['page', 'pages', 'app-window'],
  command: ['command', 'commands', 'terminal'],
  rpc: ['call', 'calls', 'radio-tower'],
  take: ['listener', 'listeners', 'inbox'],
  start: ['when it loads', 'when it loads', 'play'],
  markup: ['what it shows', 'what it shows', 'layout-template'],
  text: ['text', 'texts', 'file-text'],
}
// What a file answers, takes, keeps and needs, by the kind the reader gives it.
export const OFFERS = {
  route: THINGS.route,
  page: THINGS.page,
  command: THINGS.command,
  rpc: THINGS.rpc,
  take: ['message', 'messages', 'inbox'],
  table: ['table', 'tables', 'database'],
  setting: ['setting', 'settings', 'settings'],
}
// A function that answers an address or takes a message is known by that first.
const DOORS = ['route', 'page', 'command', 'rpc', 'take', 'start']
export function iconOfThing({ kind, offers = [] }) {
  const door = kind === 'function' || kind === 'method' || kind === 'component' ? DOORS.find((one) => offers.some(([, what]) => what === one)) : null
  return (THINGS[door ?? kind] ?? THINGS.function)[2]
}

export const SYSTEM_ICONS = { database: 'database', cache: 'zap', queue: 'list-ordered', search: 'search', storage: 'archive', service: 'cloud', package: 'package' }

// languagesOf lists a part's languages with the share of each, the most first: [{title, share}]
export function languagesOf(part) {
  const all = Object.values(part.languages).reduce((sum, lines) => sum + lines, 0) || 1
  return Object.entries(part.languages)
    .sort((a, b) => b[1] - a[1])
    .map(([id, lines]) => ({ id, title: LANGUAGES[id]?.title ?? id, share: lines / all }))
}

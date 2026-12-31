// An extension's consent card, as lines: what it asks to do, in words, with each program's full path
// and each action as its command line (reads included). For an extension that asks for something else
// since it was allowed, the lines say what is new, what it no longer asks for, and what changed of a thing
// that it had before (extension-differs.ts).
import { ROLE_OF_HOME } from '@/workbench/panels'
import SLOTS from '@/workbench/slots.json'
import { differences, type Difference } from './extension-differs'
import { whenWords } from './extension-events'
import { sizeText } from './extension-models'
import { secretPlace, type Asks, type ManifestAction, type ManifestPanel } from './extensions'

export type CardKind =
  | 'runs'
  | 'control'
  | 'projects'
  | 'notify'
  | 'terminal'
  | 'program'
  | 'host'
  | 'folder'
  | 'action'
  | 'secret'
  | 'trigger'
  | 'tool'
  | 'place'
  | 'capability'
  | 'app'
  | 'agent'
  | 'chat'
  | 'piece'
  | 'model'
  | 'local'
  | 'call'

export interface CardLine {
  key: string // the same thing asked again has the same key, so a difference can be told
  same?: string // its name in the extension's file, and how it runs: one line stands for it, whatever else of it changed
  kind: CardKind
  text: string
  title?: string // an action's or a tool's own name: enough where a heading says how all below it run
  code?: string // a command line or a path, shown as code
  tone?: 'reads' | 'changes' | 'destructive' // an action's, or a call's to a local program
  tool?: 'own' | 'asks' | 'reads' // a tool's: it changes the extension's own documents, asks first, or reads
  of?: unknown // what the extension's file says of it: more than the line does
  change?: 'new' | 'gone' | 'other' // other: it was there before, and is not all the same
  differs?: Difference[] // of an other one: what is different
}

// The run controls an extension may list, in words (internal/command/kinds.go).
export const CONTROLS: Record<string, string> = {
  'control.answer': 'answer a task’s question',
  'control.decide': 'make a task’s decision',
  'control.accept': 'accept a task’s work',
  'control.steer': 'steer a task',
  'control.done': 'mark a task done',
  'control.retry': 'retry a task',
  'control.pin': 'pin a task’s model',
  'control.unpin': 'unpin a task’s model',
  'control.set': 'change a run setting',
  'control.drain': 'drain a run',
  'control.resume': 'resume a run',
  'control.stop': 'stop a run',
  'control.models': 'change a run’s models',
  'control.agents': 'change a run’s agents',
  'control.agent': 'change a task’s agent',
  'control.skills': 'change a task’s skills',
  'handoff.note': 'write a note to a run’s handoff',
}

// quote writes an argument as a shell would need it, so the line reads as what runs.
function quote(arg: string): string {
  if (arg === '') return "''"
  return /^[A-Za-z0-9_@%+=:,./{}-]+$/.test(arg) ? arg : `'${arg.replace(/'/g, `'\\''`)}'`
}

// commandLine is an action's command line, its {fields} left as they are, with the program's full path
// when PATH has it.
export function commandLine(action: ManifestAction, programs?: Record<string, string>): string {
  const [program, ...args] = action.run
  const full = programs?.[program] || program
  const line = [full, ...args].map(quote).join(' ')
  return action.stdin ? `${line} < {${action.stdin}}` : line
}

// What each capability opens for its pages, in words (internal/extensions/apps.go).
const CAPABILITIES: Record<string, string> = {
  wasm: 'Run compiled code (WebAssembly) inside its own page',
  workers: 'Do long work beside its own page, so the page stays quick',
  threads: 'Use several cores of the processor at once for that work',
  fullscreen: 'Fill the screen when you ask it to',
  'pointer-lock': 'Hold the pointer inside its page while you drag or look around',
  clipboard: 'Copy pictures and other data to the clipboard, and read it when you paste',
  'large-files': 'Read and write files of up to 512 MB in its folders',
  'own-files': 'Keep up to 2 GB of files of its own on this computer, outside your projects',
  sound: 'Play sound by itself, also when its page is not open',
}

// The kinds of piece, as the card names them.
const PIECES: Record<string, string> = { key: 'Put a key', menu: 'Put entries in the menu', mark: 'Show a mark', section: 'Show a section', provider: 'Offer something to attach' }

// kinds are file endings in words: .svg, .png or .ico.
const kinds = (list: string[]) => list.map((k) => `.${k}`).join(', ').replace(/, ([^,]*)$/, ' or $1')

// What an extension only reads, for a program is built from it: the endings of the stylesheets, and the names of the token files
// (kinds.go).
const SHEETS = ['css', 'scss', 'sass', 'less']
const TOKENS = ['*.tokens', '*.tokens.json', 'tokens.json', 'theme.json', '*.resolver.json', 'tailwind.config.*']

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

const PLACES: Record<string, string> = { main: 'as a page of its own', detail: 'in the detail pane', stream: 'in the drawer', tool: 'in the detail pane' }

// cardLines is what an extension asks for, one line per thing the user allows. A program's full path is
// the one the card was made with (asks.paths), else programs. For a program in unsure the app does not
// know its commands, so the card says it cannot tell which of the actions change something. panels name
// the panels whose places it asks for (Z18); without them, a place names its panel's id.
export function cardLines(asks: Asks | undefined, programs?: Record<string, string>, unsure: string[] = [], panels: ManifestPanel[] = []): CardLine[] {
  programs = asks?.paths ?? programs
  const lines: CardLine[] = []
  const p = asks?.permissions ?? {}
  if (p.runs === 'control') {
    lines.push({ key: 'runs', kind: 'runs', text: 'See forge’s runs and the picked project, and ask to control runs: each control opens the confirm dialog first' })
  } else if (p.runs) {
    lines.push({ key: 'runs', kind: 'runs', text: 'See forge’s runs, their tasks and the picked project' })
  }
  for (const kind of p.controls ?? []) {
    lines.push({ key: `control:${kind}`, kind: 'control', text: `Ask to ${CONTROLS[kind] ?? kind}`, code: kind })
  }
  if (p.projects) lines.push({ key: 'projects', kind: 'projects', text: 'Read your other projects in the app too, not only the picked one: with the actions below that change nothing, and in the folders listed here' })
  if (p.notify) lines.push({ key: 'notify', kind: 'notify', text: 'Put notifications in the bell' })
  if (p.terminal) lines.push({ key: 'terminal', kind: 'terminal', text: 'Open terminals in the app' })
  for (const program of p.programs ?? []) {
    const full = programs?.[program]
    const named = program === 'forge' ? 'forge, the command this app belongs to' : program
    let text = full === '' ? `Run ${program}, which is not on PATH here` : `Run ${named}, only as its actions below say`
    if (unsure.includes(program)) {
      text += `. The app does not know ${program}’s commands, so it cannot tell which of them change something: it asks you first only for the ones the extension marks`
    }
    lines.push({ key: `program:${program}:${full ?? ''}`, kind: 'program', text, code: full || program })
  }
  for (const host of p.hosts ?? []) lines.push({ key: `host:${host}`, kind: 'host', text: `Reach ${host} over https`, code: `https://${host}` })
  for (const folder of p.folders ?? []) lines.push({ key: `folder:${folder}`, kind: 'folder', text: `Read and write ${folder} in the picked project`, code: folder })
  const changes = p.files?.write ?? []
  const only = (p.files?.read ?? []).filter((kind) => !changes.includes(kind))
  const sheets = only.filter((kind) => SHEETS.includes(kind))
  const tokens = only.includes('tokens')
  const reads = only.filter((kind) => !sheets.includes(kind) && kind !== 'tokens')
  if (changes.length) lines.push({ key: `files:write:${changes.join(',')}`, kind: 'folder', text: `Read and change every ${kinds(changes)} file of the picked project, wherever it is`, code: changes.map((k) => `*.${k}`).join(' ') })
  if (reads.length) lines.push({ key: `files:read:${reads.join(',')}`, kind: 'folder', text: `Read every ${kinds(reads)} file of the picked project, wherever it is`, code: reads.map((k) => `*.${k}`).join(' ') })
  if (sheets.length || tokens) {
    const what = [sheets.length ? 'stylesheets' : '', tokens ? 'token files' : ''].filter(Boolean).join(' and ')
    lines.push({ key: `files:sources:${[...sheets, ...(tokens ? ['tokens'] : [])].join(',')}`, kind: 'folder', text: `Read the ${what} of the picked project, wherever they are`, code: [...sheets.map((k) => `*.${k}`), ...(tokens ? TOKENS : [])].join(' ') })
  }
  for (const [name, action] of Object.entries(asks?.actions ?? {}).sort(([a], [b]) => a.localeCompare(b))) {
    const code = commandLine(action, programs)
    const tone = action.destructive ? 'destructive' : action.changes ? 'changes' : 'reads'
    const where = action.cwd === 'none' ? 'in an empty folder' : 'in the picked project'
    const how = tone === 'reads' ? 'runs at once' : 'asks you first, with this line'
    const program = programs?.[action.run[0]] || action.run[0]
    lines.push({ key: `action:${name}:${code}:${tone}`, same: `action:${name}:${tone}:${where}:${program}`, kind: 'action', text: `${action.title}: ${how}, ${where}`, title: action.title, code, tone, of: action })
  }
  for (const [name, secret] of Object.entries(asks?.secrets ?? {}).sort(([a], [b]) => a.localeCompare(b))) {
    const place = secretPlace(secret, asks?.local)
    const key = `secret:${name}:${secret.header}:${place}`
    lines.push({ key, same: key, kind: 'secret', text: `Keep a secret, ${secret.title}, that you type in; it goes only in the ${secret.header} header to ${place}`, of: secret })
  }
  for (const [i, t] of (asks?.on ?? []).entries()) {
    const same = `trigger:${t.event}:${JSON.stringify(t.when ?? {})}:${t.act}`
    lines.push({ key: `${same}:${i}`, same, kind: 'trigger', text: `${whenWords(t.event, t.when)}: ${t.title}`, code: t.act, of: t })
  }
  // Tools (X26): an AI in a harness session may call these actions; a change still asks you first. A
  // live one (handler page) changes nothing but the extension's own documents, and asks nothing.
  for (const [name, tool] of Object.entries(asks?.tools ?? {}).sort(([a], [b]) => a.localeCompare(b))) {
    const action = tool.action ? asks?.actions?.[tool.action] : undefined
    const title = tool.title ?? action?.title ?? tool.action ?? name
    const how =
      tool.handler === 'page'
        ? tool.changes
          ? 'it changes the extension’s own documents at once, and you can undo it there'
          : 'it only reads, at once'
        : action?.changes
          ? 'it asks you first, as the extension does'
          : 'it runs at once'
    lines.push({ key: `tool:${name}:${tool.action ?? tool.handler ?? ''}:${tool.changes ?? ''}:${tool.description}`, same: `tool:${name}:${how}`, kind: 'tool', text: `Your AI may call ${title} (${how})`, title, code: name, tool: tool.handler === 'page' ? (tool.changes ? 'own' : 'reads') : action?.changes ? 'asks' : 'reads', of: tool })
  }
  // What makes it an app of its own (round 2): its page, its agents and chats, its pieces, its models.
  if (asks?.app) {
    const { title, icon, opens = [] } = asks.app
    lines.push({ key: `app:${title ?? ''}:${icon}`, same: 'app', kind: 'app', text: `Have an icon of its own on the bar${title ? `, ${title},` : ''} and a page that fills the window`, of: { ...asks.app, opens: undefined } })
    if (opens.length) lines.push({ key: `opens:${opens.join(',')}`, kind: 'app', text: `Be offered where the app shows a ${kinds(opens)} file, to open it` })
  }
  for (const [name, agent] of Object.entries(asks?.agents ?? {}).sort(([a], [b]) => a.localeCompare(b))) {
    const skills = agent.skills?.length ? ` and ${count(agent.skills.length, 'skill')} of its own` : ''
    lines.push({ key: `agent:${name}:${agent.file}:${(agent.skills ?? []).join(',')}`, same: `agent:${name}`, kind: 'agent', text: `Bring an agent, ${agent.title}, with its instructions${skills}`, code: agent.file, of: agent })
  }
  for (const chat of asks?.chats ?? []) {
    const agent = asks?.agents?.[chat.agent]?.title ?? chat.agent
    const tools = chat.tools?.length ?? Object.keys(asks?.tools ?? {}).length
    const what = tools ? `reads your project and uses ${count(tools, 'tool')} of the extension` : 'only reads your project'
    lines.push({ key: `chat:${chat.id}:${chat.agent}:${(chat.tools ?? []).join(',')}`, same: `chat:${chat.id}`, kind: 'chat', text: `Have a chat, ${chat.title}, where ${agent} answers on the harness you pick: it ${what}`, code: chat.id, of: chat })
  }
  for (const p of asks?.pieces ?? []) {
    const slot = SLOTS.find((s) => s.name === p.slot)
    const where = slot ? slot.where.replace(/^(A|An|The) /, (w) => w.toLowerCase()) : p.slot
    const same = `piece:${p.id}:${p.slot}:${p.kind}`
    lines.push({ key: `${same}:${p.act ?? p.open ?? p.page ?? ''}`, same, kind: 'piece', text: `${PIECES[p.kind] ?? 'Add something'}, ${p.title}: ${where}`, code: p.slot, of: p })
  }
  for (const m of asks?.models ?? []) {
    const size = m.files.reduce((sum, f) => sum + (f.url ? (f.size ?? 0) : 0), 0)
    const from = [...new Set(m.files.flatMap((f) => (f.url ? [hostOf(f.url)] : [])))].join(', ')
    const text = size ? `Ask you to get the model ${m.title}, ${sizeText(size)} from ${from}. It runs on this computer` : `Run the model ${m.title}, which comes with it, on this computer`
    lines.push({ key: `model:${m.id}:${m.files.map((f) => f.sha256 ?? f.path).join(',')}`, same: `model:${m.id}:${from}`, kind: 'model', text, code: m.license, of: m })
  }
  // The app checks what is said to a program, not what the program does with it: the card says so.
  for (const p of asks?.local ?? []) {
    const about = p.about ? ` ${p.about.replace(/[.\s]*$/, '.')}` : ''
    const without = p.optional ? ' It works without it, too.' : ''
    const text = `Talk to ${p.title} on this computer, port ${p.port}, while you run it.${about} What ${p.title} does with what it hears is up to ${p.title}.${without}`
    lines.push({ key: `local:${p.id}:${p.port}:${p.probe.path}:${p.probe.has}`, same: `local:${p.id}:${p.port}`, kind: 'local', text, title: p.title, code: `127.0.0.1:${p.port}`, of: { ...p, calls: undefined } })
    for (const c of p.calls) {
      const code = `${c.method} ${c.path}`
      lines.push({
        key: `call:${p.id}:${code}:${c.changes ? 'changes' : 'reads'}:${c.stream ? 'stream' : ''}`,
        same: `call:${p.id}:${code}:${c.changes ? 'changes' : 'reads'}`,
        kind: 'call',
        text: `${c.title ?? code}: ${c.changes ? 'asks you first, each time' : 'goes at once'}`,
        title: c.title,
        code,
        tone: c.method === 'DELETE' ? 'destructive' : c.changes ? 'changes' : 'reads',
        of: c,
      })
    }
  }
  for (const capability of asks?.capabilities ?? []) {
    lines.push({ key: `capability:${capability}`, kind: 'capability', text: CAPABILITIES[capability] ?? `Use ${capability}`, code: capability })
  }
  // Places (Z18): a tab on every project or run page is given that project or run.
  for (const [id, place] of Object.entries(asks?.places ?? {}).sort(([a], [b]) => a.localeCompare(b))) {
    const panel = panels.find((p) => p.id === id)
    const title = panel?.title ?? id
    // A panel that names no role shows where its home says (roleOf in extensions.ts).
    const role = place.role ?? ROLE_OF_HOME[panel?.home ?? 'center']
    const text =
      place.scope && role === 'main' ? `Show ${title} as a tab on every ${place.scope} page, given that ${place.scope}` : `Show ${title} ${PLACES[role] ?? PLACES.main}`
    lines.push({ key: `place:${id}:${place.role ?? ''}:${place.scope ?? ''}`, kind: 'place', text, code: id })
  }
  return lines
}

function hostOf(url: string): string {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

// cardDiff is the card of an extension that asks for something else than what was allowed: every line
// it asks for now, the new ones marked, and those of a thing that it had before and that changed. What it
// no longer asks for is at the end. An action that asked you first and now runs at once, in another
// folder or by another program, is a new one, and the one that you allowed is gone.
export function cardDiff(allowed: Asks | undefined, asks: Asks | undefined, programs?: Record<string, string>, unsure: string[] = [], panels: ManifestPanel[] = []): CardLine[] {
  const had = cardLines(allowed, programs, unsure, panels)
  const now = cardLines(asks, programs, unsure, panels)
  const was: (CardLine | undefined)[] = now.map(() => undefined)
  const reads = (l: CardLine) => `${l.kind}\n${l.code ?? ''}\n${l.text}`
  // Each finds what it was: itself, else one that reads the same, else the one of its name.
  for (const mark of [(l: CardLine) => `${l.key}\n${reads(l)}`, reads, (l: CardLine) => l.same]) {
    now.forEach((l, i) => {
      const at = was[i] || mark(l) === undefined ? -1 : had.findIndex((one) => mark(one) === mark(l))
      if (at >= 0) was[i] = had.splice(at, 1)[0]
    })
  }
  return [
    ...now.map((l, i): CardLine => {
      const before = was[i]
      if (!before) return { ...l, change: 'new' }
      const differs = differences(before, l)
      return differs.length ? { ...l, change: 'other', differs } : l
    }),
    ...had.map((l): CardLine => ({ ...l, change: 'gone' })),
  ]
}

// asksElse says of a line of cardDiff that it asks for something else than you allowed: a new line, one that is gone, or another
// command. In all others only the words around it changed.
export const asksElse = (line: CardLine): boolean => line.change !== 'other' || !!line.differs?.some((one) => one.command)

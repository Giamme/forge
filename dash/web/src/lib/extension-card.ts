// An extension's consent card, as lines: what it asks to do, in words, with each program's full path
// and each action as its command line (reads included). For an extension that asks for something new
// since it was allowed, the lines say what is new and what it no longer asks for.
import { ROLE_OF_HOME } from '@/workbench/panels'
import type { Asks, ManifestAction, ManifestPanel } from './extensions'

export type CardKind = 'runs' | 'control' | 'notify' | 'terminal' | 'program' | 'host' | 'folder' | 'action' | 'secret' | 'trigger' | 'tool' | 'place'

export interface CardLine {
  key: string // the same thing asked again has the same key, so a difference can be told
  kind: CardKind
  text: string
  code?: string // a command line or a path, shown as code
  tone?: 'reads' | 'changes' | 'destructive' // an action's
  change?: 'new' | 'gone'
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
  if (p.notify) lines.push({ key: 'notify', kind: 'notify', text: 'Put notifications in the bell' })
  if (p.terminal) lines.push({ key: 'terminal', kind: 'terminal', text: 'Open terminals in the app' })
  for (const program of p.programs ?? []) {
    const full = programs?.[program]
    let text = full === '' ? `Run ${program}, which is not on PATH here` : `Run ${program}, only as its actions below say`
    if (unsure.includes(program)) {
      text += `. The app does not know ${program}’s commands, so it cannot tell which of them change something: it asks you first only for the ones the extension marks`
    }
    lines.push({ key: `program:${program}:${full ?? ''}`, kind: 'program', text, code: full || program })
  }
  for (const host of p.hosts ?? []) lines.push({ key: `host:${host}`, kind: 'host', text: `Reach ${host} over https`, code: `https://${host}` })
  for (const folder of p.folders ?? []) lines.push({ key: `folder:${folder}`, kind: 'folder', text: `Read and write ${folder} in the picked project`, code: folder })
  for (const [name, action] of Object.entries(asks?.actions ?? {}).sort(([a], [b]) => a.localeCompare(b))) {
    const code = commandLine(action, programs)
    const tone = action.destructive ? 'destructive' : action.changes ? 'changes' : 'reads'
    const where = action.cwd === 'none' ? 'in an empty folder' : 'in the picked project'
    const how = tone === 'reads' ? 'runs at once' : 'asks you first, with this line'
    lines.push({ key: `action:${name}:${code}:${tone}`, kind: 'action', text: `${action.title}: ${how}, ${where}`, code, tone })
  }
  for (const [name, secret] of Object.entries(asks?.secrets ?? {}).sort(([a], [b]) => a.localeCompare(b))) {
    const hosts = secret.hosts.join(', ')
    lines.push({ key: `secret:${name}:${secret.header}:${hosts}`, kind: 'secret', text: `Keep a secret, ${secret.title}, that you type in; it goes only in the ${secret.header} header to ${hosts}` })
  }
  for (const [i, t] of (asks?.on ?? []).entries()) {
    const when = Object.entries(t.when ?? {})
      .map(([k, v]) => `${k} is ${v}`)
      .join(' and ')
    lines.push({ key: `trigger:${t.event}:${JSON.stringify(t.when ?? {})}:${t.act}:${i}`, kind: 'trigger', text: `When ${t.event}${when ? ` and ${when}` : ''}: ${t.title}`, code: t.act })
  }
  // Tools (X26): an AI in a harness session may call these actions; a change still asks you first.
  for (const [name, tool] of Object.entries(asks?.tools ?? {}).sort(([a], [b]) => a.localeCompare(b))) {
    const action = asks?.actions?.[tool.action]
    const title = tool.title ?? action?.title ?? tool.action
    const how = action?.changes ? 'it asks you first, as the extension does' : 'it runs at once'
    lines.push({ key: `tool:${name}:${tool.action}:${tool.description}`, kind: 'tool', text: `Your AI may call ${title} (${how})`, code: name })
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

// cardDiff is the card of an extension that asks for something else than what was allowed: every line
// it asks for now, the new ones marked, and what it no longer asks for at the end.
export function cardDiff(allowed: Asks | undefined, asks: Asks | undefined, programs?: Record<string, string>, unsure: string[] = [], panels: ManifestPanel[] = []): CardLine[] {
  const before = cardLines(allowed, programs, unsure, panels)
  const now = cardLines(asks, programs, unsure, panels)
  const had = new Set(before.map((l) => `${l.key}\n${l.text}`))
  const has = new Set(now.map((l) => `${l.key}\n${l.text}`))
  return [
    ...now.map((l) => (had.has(`${l.key}\n${l.text}`) ? l : { ...l, change: 'new' as const })),
    ...before.filter((l) => !has.has(`${l.key}\n${l.text}`)).map((l) => ({ ...l, change: 'gone' as const })),
  ]
}

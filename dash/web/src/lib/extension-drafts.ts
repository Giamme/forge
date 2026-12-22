// New extension (X16, #374) and Send to the AI (X17, #375): the app starts an extension in a new
// folder among its drafts (the starter and the forge-extension skill, loaded at once), and opens an AI
// harness there with the description typed in as its first message, for the user to send. Its panels
// reload on each save; like any extension it runs only once the user accepts its card. Later, the
// extension's problems are typed into that same session, again unsent.
import { api } from './api'
import type { Extension, ExtensionProblem } from './extensions'
import type { TerminalInfo } from './terminals'

// The longest line the app types into a terminal (term.MaxTyped).
export const MAX_TYPED = 1000

// The skill's folder inside a draft (extensions.SkillFolder).
export const SKILL_FOLDER = '.forge-skill'

// Template is the starter a new extension begins as (extensions.Templates): a panel, or an app of its own.
export type Template = 'panel' | 'app'

const STARTERS: Record<Template, string> = {
  panel: "It starts from forge's starter of a panel.",
  app: "It starts from forge's starter of an app, which keeps notes: keep its shape (a page, a document, tools for an AI, a chat) and put its own document where the notes are.",
}

// startDraft writes a new extension's folder and loads it: POST /app/extensions/new.
export function startDraft(name: string, template: Template = 'panel'): Promise<Extension> {
  return api.post<Extension>('/app/extensions/new', { name, template })
}

// typeInto types one line into a terminal, unsent: POST /app/terminals/<id>/type.
export function typeInto(id: string, text: string): Promise<unknown> {
  return api.post(`/app/terminals/${encodeURIComponent(id)}/type`, { text })
}

// oneLine joins text into one line of printable characters at most max long, cut with an ellipsis.
export function oneLine(text: string, max = MAX_TYPED): string {
  // eslint-disable-next-line no-control-regex
  const flat = text.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim()
  const chars = [...flat]
  return chars.length <= max ? flat : `${chars.slice(0, max - 1).join('')}…`
}

function join(dir: string, ...parts: string[]): string {
  const sep = dir.includes('\\') && !dir.includes('/') ? '\\' : '/'
  return [dir.replace(/[/\\]+$/, ''), ...parts].join(sep)
}

// buildPrompt is the first message for the AI that builds the extension in dir: the description,
// and how to work there (the skill, the check, the live panel). For a harness the app opens, it is one
// line typed in; for an AI elsewhere it is the text to paste.
export function buildPrompt(description: string, dir: string, typed: boolean, template: Template = 'panel'): string {
  const skill = join(dir, SKILL_FOLDER, 'SKILL.md')
  const parts = [
    `Build a Forge dashboard extension in the folder ${dir}. ${STARTERS[template]}`,
    `What it should do: ${description.trim()}`,
    `First read ${skill} and follow it: run forge dash ext schema, edit the files in that folder, and run forge dash ext check --live ${dir} until it reports no problem.`,
    'The app already loads the folder and reloads its panels on each save. I accept its card in the app myself: never try to.',
  ]
  if (!typed) return parts.join('\n\n')
  // One line, the description cut first when it is too long to type.
  const rest = oneLine([parts[0], parts[2], parts[3]].join(' '))
  const room = MAX_TYPED - [...rest].length - ' What it should do: '.length
  return oneLine(`${parts[0]} What it should do: ${oneLine(description, Math.max(80, room))} ${parts[2]} ${parts[3]}`)
}

// problemsLine is an extension's problems as one line for the AI building it, unsent.
export function problemsLine(e: Pick<Extension, 'dir' | 'problems' | 'runtime'>, extra: string[] = []): string {
  const all = [...(e.problems ?? []), ...(e.runtime ?? [])].map((p: ExtensionProblem) => {
    const at = [p.file, p.field, p.line ? `line ${p.line}` : '', p.method ? `(${p.method})` : ''].filter(Boolean).join(' ')
    return `${at}: ${p.problem}${p.fix ? `. Fix: ${p.fix}` : ''}`
  })
  return oneLine(`Fix these problems of the extension in ${e.dir ?? 'this folder'}, then check it again with forge dash ext check --live: ${[...all, ...extra].join(' | ')}`)
}

// buildingSession is the terminal that builds the extension in dir: a harness session opened there
// that still runs, the newest first.
export function buildingSession(sessions: readonly TerminalInfo[] | undefined, dir: string | undefined): TerminalInfo | undefined {
  if (!dir || !sessions) return undefined
  const same = (a: string) => a.replace(/[/\\]+$/, '') === dir.replace(/[/\\]+$/, '')
  return [...sessions].reverse().find((s) => s.running && !!s.harness && same(s.dir))
}

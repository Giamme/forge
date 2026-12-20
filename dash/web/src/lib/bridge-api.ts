// The bridge's method table (Contract 2 of the extensions plan): each method a frame may call, the
// permission it needs, and who answers it. The page is where the table is written; a test writes it to
// dash/internal/extensions/api.json, which the Go broker embeds, so the two never disagree about what a
// method needs. The kit (#363) is typed from the same file.
//
// answers: 'page' is a method about the workbench, which the page carries out; when it needs a
// permission, the broker is asked first (POST /app/extensions/call answers {page: true}) and decides.
// 'broker' is one the broker carries out itself. later names the issue a method comes with: until then
// it answers unavailable.

// The permissions a method can need, as the manifest's permissions name them.
export type Permission = '' | 'runs' | 'notify' | 'programs' | 'hosts' | 'folders' | 'terminal'

export interface MethodDef {
  name: string
  permission: Permission
  answers: 'page' | 'broker'
  // click: only while the user has just clicked or typed in the frame (the browser's user activation).
  click?: boolean
  // events: what the frame is sent after it called this method.
  events?: string[]
  later?: string
  about: string
}

export interface EventDef {
  name: string
  permission: Permission
  about: string
}

export const BRIDGE_API_VERSION = 1

export const METHODS: MethodDef[] = [
  { name: 'hello', permission: '', answers: 'page', about: 'The contract version, the extension and panel, the theme, the granted permissions and the settings; the picked project and run when runs is granted' },
  { name: 'runs.list', permission: 'runs', answers: 'page', about: "Forge's runs, as the app's own panels read them" },
  { name: 'runs.get', permission: 'runs', answers: 'page', about: 'One run with its tasks: {run}' },
  { name: 'runs.follow', permission: 'runs', answers: 'page', events: ['runs.changed'], about: 'runs.changed for the list, or for one run with {run}; {on: false} stops it' },
  { name: 'project.get', permission: 'runs', answers: 'page', events: ['project.changed'], about: 'The picked project: id, name, root' },
  { name: 'selection.get', permission: 'runs', answers: 'page', events: ['selection.changed'], about: 'The picked run and task' },
  { name: 'selection.pick', permission: 'runs', answers: 'page', about: 'Picks a run, and a task in it: {run, task}' },
  { name: 'ui.open', permission: '', answers: 'page', about: "Opens one of its own panels, or an app panel, by id: {panel}" },
  { name: 'ui.toast', permission: '', answers: 'page', about: 'A toast: {title, description, lamp}' },
  { name: 'ui.status', permission: '', answers: 'page', about: "The extension's status bar item: {text, lamp}; an empty text takes it away" },
  { name: 'ui.notify', permission: 'notify', answers: 'broker', about: 'A notification in the bell, told once per key: {key, title, meta}' },
  { name: 'ui.start_run', permission: '', answers: 'page', about: 'Opens Start a run with a goal written in: {goal}; the user sends it' },
  { name: 'ui.open_url', permission: '', answers: 'page', click: true, about: 'Opens an http or https address in the browser: {url}' },
  { name: 'ui.copy', permission: '', answers: 'page', click: true, about: 'Copies text: {text}' },
  { name: 'ui.key', permission: '', answers: 'page', about: 'Hands a key the frame did not use to the app, so the workbench keys work from it: {key, code, ctrl, alt, shift, meta}' },
  { name: 'state.get', permission: '', answers: 'page', about: "This panel's own small state, kept with the layout" },
  { name: 'state.set', permission: '', answers: 'page', about: "Keeps this panel's state: {state}, 64 KB at most" },
  { name: 'store.get', permission: '', answers: 'broker', about: 'A stored value: {key, scope}; scope global (the default) or project' },
  { name: 'store.set', permission: '', answers: 'broker', about: 'Stores a value: {key, value, scope}; 5 MB in all' },
  { name: 'store.remove', permission: '', answers: 'broker', about: 'Removes a stored value: {key, scope}' },
  { name: 'store.keys', permission: '', answers: 'broker', about: 'The stored keys: {scope, prefix}' },
  { name: 'settings.get', permission: '', answers: 'broker', events: ['settings.changed'], about: "The extension's settings, as the user set them or by default" },
  { name: 'act', permission: 'programs', answers: 'broker', later: 'X9', about: 'Runs a declared action: {name, fields}' },
  { name: 'net.fetch', permission: 'hosts', answers: 'broker', later: 'X11', about: 'A request to a listed host' },
  { name: 'files.list', permission: 'folders', answers: 'broker', later: 'X20', about: "A declared folder's files" },
  { name: 'files.read', permission: 'folders', answers: 'broker', later: 'X20', about: 'Reads a file of a declared folder' },
  { name: 'files.write', permission: 'folders', answers: 'broker', later: 'X20', about: 'Writes a file of a declared folder' },
  { name: 'files.watch', permission: 'folders', answers: 'broker', later: 'X20', about: "files.changed for a declared folder" },
  { name: 'terminal.open', permission: 'terminal', answers: 'page', later: 'X9', about: 'A terminal panel with a command typed in and not run' },
]

export const EVENTS: EventDef[] = [
  { name: 'theme.changed', permission: '', about: 'The theme again, after the user changed it or the system went dark or light' },
  { name: 'visible.changed', permission: '', about: 'The panel was shown or hidden: {visible}' },
  { name: 'runs.changed', permission: 'runs', about: 'The run list, or the run followed: {runs} or {run, detail}' },
  { name: 'project.changed', permission: 'runs', about: 'The picked project' },
  { name: 'selection.changed', permission: 'runs', about: 'The picked run and task' },
  { name: 'settings.changed', permission: '', about: 'The settings, after the user changed them' },
]

// The errors a call can get, by data.kind, with their JSON-RPC codes.
export const ERRORS = {
  invalid: -32602,
  unavailable: -32601,
  permission: -32003,
  cancelled: -32004,
  too_large: -32005,
  timeout: -32006,
  busy: -32007,
} as const
export type ErrorKind = keyof typeof ERRORS

// The limits, per extension.
export const LIMITS = { calls: 8, message: 1 << 20, storage: 5 << 20, state: 64 << 10 } as const

const BY_NAME = new Map(METHODS.map((m) => [m.name, m]))

export function methodDef(name: string): MethodDef | undefined {
  return BY_NAME.get(name)
}

// apiText is api.json, as the Go broker embeds it.
export function apiText(): string {
  return `${JSON.stringify({ version: BRIDGE_API_VERSION, methods: METHODS, events: EVENTS, errors: ERRORS, limits: LIMITS }, null, 2)}\n`
}

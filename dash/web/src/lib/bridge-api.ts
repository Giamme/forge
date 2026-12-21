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
export type Permission = '' | 'runs' | 'control' | 'notify' | 'programs' | 'hosts' | 'folders' | 'terminal'

export interface MethodDef {
  name: string
  permission: Permission
  answers: 'page' | 'broker'
  // click: only while the user has just clicked or typed in the frame (the browser's user activation).
  click?: boolean
  // events: what the frame is sent after it called this method.
  events?: string[]
  // long: the page gives it no time limit of its own; its own limits hold (an action's timeout, the
  // user's answer in the confirm dialog).
  long?: boolean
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
  {
    name: 'scope.get',
    permission: 'runs',
    answers: 'page',
    events: ['scope.changed'],
    about: "What a tab with a scope is about: {scope: 'project', project: {id, name, root}} on a project page, {scope: 'run', run} on a run page; {scope: null} for a panel without one",
  },
  {
    name: 'runs.events',
    permission: 'runs',
    answers: 'broker',
    about: 'The run events after a number, to catch up: {after, limit}; answers {events, last, gap}. Each event also comes unasked while the frame is open',
  },
  {
    name: 'runs.control',
    permission: 'control',
    answers: 'broker',
    long: true,
    about:
      "Asks for one of forge's run controls that its controls list names: {kind, run, ...that command's fields}. The confirm dialog shows the forge line and the extension that asks; it answers {stdout, stderr, code} once it ended, or cancelled",
  },
  { name: 'ui.open', permission: '', answers: 'page', about: "Opens one of its own panels, or an app panel, by id: {panel}" },
  { name: 'ui.toast', permission: '', answers: 'page', about: 'A toast: {title, description, lamp}' },
  { name: 'ui.status', permission: '', answers: 'page', about: "The extension's status bar item: {text, lamp}; an empty text takes it away" },
  { name: 'ui.notify', permission: 'notify', answers: 'broker', about: 'A notification in the bell, told once per key: {key, title, meta}' },
  { name: 'ui.start_run', permission: '', answers: 'page', about: "Opens Start a run with a goal written in, in the frame's project: {goal}; the user sends it" },
  { name: 'ui.open_url', permission: '', answers: 'page', click: true, about: 'Opens an http or https address in the browser: {url}' },
  { name: 'ui.copy', permission: '', answers: 'page', click: true, about: 'Copies text: {text}' },
  { name: 'ui.key', permission: '', answers: 'page', about: 'Hands a key the frame did not use to the app, so the workbench keys work from it: {key, code, ctrl, alt, shift, meta}. A Tab past the last control (Shift+Tab before the first) goes on through the app' },
  { name: 'state.get', permission: '', answers: 'page', about: "This panel's own small state, kept with the layout" },
  { name: 'state.set', permission: '', answers: 'page', about: "Keeps this panel's state: {state}, 64 KB at most" },
  { name: 'store.get', permission: '', answers: 'broker', about: 'A stored value: {key, scope}; scope global (the default) or project' },
  { name: 'store.set', permission: '', answers: 'broker', about: 'Stores a value: {key, value, scope}; 5 MB in all. The extension’s other frames hear store.changed' },
  { name: 'store.remove', permission: '', answers: 'broker', about: 'Removes a stored value: {key, scope}' },
  { name: 'store.keys', permission: '', answers: 'broker', about: 'The stored keys: {scope, prefix}' },
  { name: 'settings.get', permission: '', answers: 'broker', events: ['settings.changed'], about: "The extension's settings, as the user set them or by default" },
  {
    name: 'act',
    permission: 'programs',
    answers: 'broker',
    long: true,
    about:
      'Runs a declared action: {name, fields}. A read answers {stdout, stderr, code} at once; a change asks the user in the confirm dialog first and answers the same once it ended, or cancelled',
  },
  {
    name: 'net.fetch',
    permission: 'hosts',
    answers: 'broker',
    long: true,
    about:
      'A request to a listed host, over https: {url, method, headers, body, secret}. GET and HEAD answer at once; any other method asks the user in the app’s dialog first. A secret fills its header and never comes back. Answers {status, url, headers, body, base64}',
  },
  { name: 'secrets.status', permission: 'hosts', answers: 'broker', about: 'Which of its secrets the user typed in: answers {set: [names]}' },
  { name: 'secrets.ask', permission: 'hosts', answers: 'page', click: true, about: 'Opens the app’s dialog where the user types a secret in: {name}; answers {set}' },
  {
    name: 'files.list',
    permission: 'folders',
    answers: 'broker',
    about: "A declared folder's files, in the picked project: {folder, path, deep}. Answers {entries: [{path, dir, size, modified, href}], truncated}; 2,000 entries at most; href loads the file in a frame",
  },
  { name: 'files.read', permission: 'folders', answers: 'broker', about: 'Reads a file of a declared folder: {folder, path}. Answers {path, size, modified, href, text} or data (base64) for one that is not text; 2 MB at most' },
  {
    name: 'files.write',
    permission: 'folders',
    answers: 'broker',
    about: 'Writes a file of a declared folder, making its folders: {folder, path, text} or data (base64). No dot files, only the file types the app serves, 2 MB at most; refused in read-only mode',
  },
  { name: 'files.watch', permission: 'folders', answers: 'broker', events: ['files.changed'], about: 'files.changed when a file of a declared folder comes, changes or goes: {folder}' },
  {
    name: 'terminal.open',
    permission: 'terminal',
    answers: 'page',
    click: true,
    about: 'Opens a terminal in the picked project (else the home folder) with one line typed in and not run: {line, title}; the user presses Enter. Answers {id}',
  },
]

export const EVENTS: EventDef[] = [
  { name: 'theme.changed', permission: '', about: 'The theme again, after the user changed it or the system went dark or light' },
  { name: 'visible.changed', permission: '', about: 'The panel was shown or hidden: {visible}' },
  { name: 'focus.entered', permission: '', about: "Tab brought the focus into the frame: {from: 'start' | 'end'}; the kit puts it on the page's first or last control" },
  { name: 'runs.changed', permission: 'runs', about: 'The run list, or the run followed: {runs} or {run, detail}' },
  { name: 'project.changed', permission: 'runs', about: 'The picked project' },
  { name: 'selection.changed', permission: 'runs', about: 'The picked run and task' },
  { name: 'scope.changed', permission: 'runs', about: 'The project or run a tab with a scope is about, when the page shows another' },
  { name: 'settings.changed', permission: '', about: 'The settings, after the user changed them' },
  { name: 'store.changed', permission: '', about: 'Another frame of the same extension stored or removed a value: {key, scope}' },
  { name: 'files.changed', permission: 'folders', about: 'Files of a watched folder came, changed or went: {folder, paths}' },
  // The run events (Contract 5): each {seq, event, at, data}; the same stream as the bell, whatever its switches.
  { name: 'plan.ready', permission: 'runs', about: 'A plan waits for its approval: data {run, goal, project, tasks}' },
  { name: 'task.status', permission: 'runs', about: "A task's status changed: data {run, project, task, status, before}" },
  { name: 'task.needs_you', permission: 'runs', about: 'A task asks a question, needs a decision or waits on a person: data {run, project, task, which}' },
  { name: 'task.failed', permission: 'runs', about: 'A task failed; forge may still retry it: data {run, project, task, status}' },
  { name: 'run.verification', permission: 'runs', about: "A run's verification failed: data {run, project, goal}" },
  { name: 'run.review', permission: 'runs', about: 'A final review gave its verdict: data {run, project, verdict}' },
  { name: 'run.ended', permission: 'runs', about: 'A run finished, ended with failures or stopped: data {run, project, goal, outcome, branch}' },
]

// RUN_EVENTS are the events of the run-events stream, which a frame with runs gets unasked.
export const RUN_EVENTS = new Set(['plan.ready', 'task.status', 'task.needs_you', 'task.failed', 'run.verification', 'run.review', 'run.ended'])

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

// ---- the kit's copy of the table (internal/extensions/kit/api.js) and its types (forge-kit.d.ts),
// written by bridge-api.test.ts as api.json is

const camel = (name: string) => name.replace(/_([a-z])/g, (_m, c: string) => c.toUpperCase())

// kitApiText is the kit's module of the method and event names.
export function kitApiText(): string {
  const methods = METHODS.map((m) => ({ name: m.name, permission: m.permission, ...(m.later ? { later: m.later } : {}) }))
  return [
    '// Generated from the bridge method table (dash/web/src/lib/bridge-api.ts) by its test. Do not edit.',
    `export const VERSION = ${BRIDGE_API_VERSION}`,
    `export const METHODS = ${JSON.stringify(methods)}`,
    `export const EVENTS = ${JSON.stringify(EVENTS.map((e) => e.name))}`,
    `export const LIMITS = ${JSON.stringify(LIMITS)}`,
    '',
  ].join('\n')
}

// kitTypesText is forge-kit.d.ts: what an editor (and an AI writing an extension) sees of the kit.
export function kitTypesText(): string {
  const doc = (m: MethodDef) =>
    `  /** ${m.about}.${m.permission ? ` Needs the permission ${m.permission}.` : ''}${m.click ? ' Only after a click or key in the frame.' : ''}${m.later ? ` Comes with ${m.later}: unavailable until then.` : ''} */`
  const groups = new Map<string, MethodDef[]>()
  const top: MethodDef[] = []
  for (const m of METHODS) {
    const [group, member] = m.name.split('.')
    if (!member) {
      if (m.name !== 'hello') top.push(m) // forge.hello is the hello itself; call('hello') asks again
    }
    else groups.set(group, [...(groups.get(group) ?? []), m])
  }
  const out = [
    '// Generated from the bridge method table (dash/web/src/lib/bridge-api.ts) by its test. Do not edit.',
    '// The kit every extension page gets at ./~kit/: import { forge } from "./~kit/forge-kit.js".',
    '',
    `export type Method = ${METHODS.map((m) => `'${m.name}'`).join(' | ')}`,
    `export type EventName = ${EVENTS.map((e) => `'${e.name}'`).join(' | ')}`,
    `export type ErrorKind = ${Object.keys(ERRORS).map((k) => `'${k}'`).join(' | ')}`,
    'export type Params = Record<string, unknown>',
    "export type Lamp = 'off' | 'green' | 'amber' | 'red' | 'hollow-green' | 'hollow-amber' | 'hollow-red' | 'route'",
    '',
    "export interface Theme { mode: 'dark' | 'light'; palette: string; tokens: Record<string, string> }",
    'export interface Project { id: string; name: string; root: string }',
    'export interface Picked { run: string | null; task: string | null }',
    'export interface Hello {',
    '  version: number',
    '  extension: { id: string; name: string; version?: string }',
    '  panel: string',
    '  theme: Theme',
    '  permissions: Record<string, unknown>',
    '  settings: Record<string, unknown>',
    '  /** With the permission runs only. */',
    '  project?: Project | null',
    '  /** With the permission runs only. */',
    '  selection?: Picked',
    '}',
    '',
    '/** A call the app refused or could not carry out. */',
    'export declare class ForgeError extends Error {',
    '  kind: ErrorKind',
    '}',
    '',
    'export interface Forge {',
    '  /** The hello: who the page is, the theme, the permissions granted, the settings. */',
    '  hello: Promise<Hello>',
    '  /** Any method, by name. */',
    '  call(method: Method, params?: Params): Promise<any>',
    '  /** Listens to an event; answers the function that stops listening. */',
    '  on(event: EventName, listener: (params: any) => void): () => void',
  ]
  for (const m of top) {
    out.push(doc(m))
    out.push(m.name === 'act' ? '  act(name: string, fields?: Record<string, string>): Promise<any>' : `  ${m.name}(params?: Params): Promise<any>`)
  }
  for (const [group, methods] of groups) {
    out.push(`  ${group}: {`)
    for (const m of methods) {
      const member = m.name.split('.')[1]
      out.push(`  ${doc(m)}`, `    ${member}(params?: Params): Promise<any>`)
      if (camel(member) !== member) out.push(`  ${doc(m)}`, `    ${camel(member)}(params?: Params): Promise<any>`)
    }
    out.push('  }')
  }
  out.push(
    '}',
    '',
    'export declare const forge: Forge',
    '/** The hello and the port, once the app answered; forge uses it. */',
    'export declare function connect(): Promise<{ hello: Hello; port: MessagePort }>',
    '',
  )
  return out.join('\n')
}

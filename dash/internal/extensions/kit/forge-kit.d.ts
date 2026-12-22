// Generated from the bridge method table (dash/web/src/lib/bridge-api.ts) by its test. Do not edit.
// The kit every extension page gets at ./~kit/: import { forge } from "./~kit/forge-kit.js".

export type Method = 'hello' | 'runs.list' | 'runs.get' | 'runs.follow' | 'project.get' | 'selection.get' | 'selection.pick' | 'scope.get' | 'runs.events' | 'runs.control' | 'ui.open' | 'ui.toast' | 'ui.status' | 'ui.notify' | 'ui.start_run' | 'ui.open_url' | 'ui.copy' | 'ui.key' | 'state.get' | 'state.set' | 'store.get' | 'store.set' | 'store.remove' | 'store.keys' | 'settings.get' | 'act' | 'net.fetch' | 'secrets.status' | 'secrets.ask' | 'files.list' | 'files.read' | 'files.write' | 'files.watch' | 'terminal.open'
export type EventName = 'theme.changed' | 'visible.changed' | 'focus.entered' | 'runs.changed' | 'project.changed' | 'selection.changed' | 'scope.changed' | 'settings.changed' | 'store.changed' | 'files.changed' | 'plan.ready' | 'task.status' | 'task.needs_you' | 'task.failed' | 'run.verification' | 'run.review' | 'run.ended'
export type ErrorKind = 'invalid' | 'unavailable' | 'permission' | 'cancelled' | 'too_large' | 'timeout' | 'busy'
export type Params = Record<string, unknown>
export type Lamp = 'off' | 'green' | 'amber' | 'red' | 'hollow-green' | 'hollow-amber' | 'hollow-red' | 'route'

export interface Theme { mode: 'dark' | 'light'; palette: string; tokens: Record<string, string> }
export interface Project { id: string; name: string; root: string }
export interface Picked { run: string | null; task: string | null }
export interface Hello {
  version: number
  extension: { id: string; name: string; version?: string }
  panel: string
  theme: Theme
  permissions: Record<string, unknown>
  settings: Record<string, unknown>
  /** With the permission runs only. */
  project?: Project | null
  /** With the permission runs only. */
  selection?: Picked
}

/** A call the app refused or could not carry out. */
export declare class ForgeError extends Error {
  kind: ErrorKind
}

export interface Forge {
  /** The hello: who the page is, the theme, the permissions granted, the settings. */
  hello: Promise<Hello>
  /** Any method, by name. */
  call(method: Method, params?: Params): Promise<any>
  /** Listens to an event; answers the function that stops listening. */
  on(event: EventName, listener: (params: any) => void): () => void
  /** Runs a declared action: {name, fields}. A read answers {stdout, stderr, code} at once; a change asks the user in the confirm dialog first and answers the same once it ended, or cancelled. Needs the permission programs. */
  act(name: string, fields?: Record<string, string>): Promise<any>
  runs: {
    /** Forge's runs, as the app's own panels read them. Needs the permission runs. */
    list(params?: Params): Promise<any>
    /** One run with its tasks: {run}. Needs the permission runs. */
    get(params?: Params): Promise<any>
    /** runs.changed for the list, or for one run with {run}; {on: false} stops it. Needs the permission runs. */
    follow(params?: Params): Promise<any>
    /** The run events after a number, to catch up: {after, limit}; answers {events, last, gap}. Each event also comes unasked while the frame is open. Needs the permission runs. */
    events(params?: Params): Promise<any>
    /** Asks for one of forge's run controls that its controls list names: {kind, run, ...that command's fields}. The confirm dialog shows the forge line and the extension that asks; it answers {stdout, stderr, code} once it ended, or cancelled. Needs the permission control. */
    control(params?: Params): Promise<any>
  }
  project: {
    /** The picked project: id, name, root. Needs the permission runs. */
    get(params?: Params): Promise<any>
  }
  selection: {
    /** The picked run and task. Needs the permission runs. */
    get(params?: Params): Promise<any>
    /** Picks a run, and a task in it: {run, task}. Needs the permission runs. */
    pick(params?: Params): Promise<any>
  }
  scope: {
    /** What a tab with a scope is about: {scope: 'project', project: {id, name, root}} on a project page, {scope: 'run', run} on a run page; {scope: null} for a panel without one. Needs the permission runs. */
    get(params?: Params): Promise<any>
  }
  ui: {
    /** Opens one of its own panels, or an app panel, by id: {panel}. */
    open(params?: Params): Promise<any>
    /** A toast: {title, description, lamp}. */
    toast(params?: Params): Promise<any>
    /** The extension's status bar item: {text, lamp}; an empty text takes it away. */
    status(params?: Params): Promise<any>
    /** A notification in the bell, told once per key: {key, title, meta}. Needs the permission notify. */
    notify(params?: Params): Promise<any>
    /** Opens Start a run with a goal written in, in the frame's project: {goal}; the user sends it. */
    start_run(params?: Params): Promise<any>
    /** Opens Start a run with a goal written in, in the frame's project: {goal}; the user sends it. */
    startRun(params?: Params): Promise<any>
    /** Opens an http or https address in the browser: {url}. Only after a click or key in the frame. */
    open_url(params?: Params): Promise<any>
    /** Opens an http or https address in the browser: {url}. Only after a click or key in the frame. */
    openUrl(params?: Params): Promise<any>
    /** Copies text: {text}. Only after a click or key in the frame. */
    copy(params?: Params): Promise<any>
    /** Hands a key the frame did not use to the app, so the workbench keys work from it: {key, code, ctrl, alt, shift, meta}. A Tab past the last control (Shift+Tab before the first) goes on through the app. */
    key(params?: Params): Promise<any>
  }
  state: {
    /** This panel's own small state, kept with the layout. */
    get(params?: Params): Promise<any>
    /** Keeps this panel's state: {state}, 64 KB at most. */
    set(params?: Params): Promise<any>
  }
  store: {
    /** A stored value: {key, scope}; scope global (the default) or project. */
    get(params?: Params): Promise<any>
    /** Stores a value: {key, value, scope}; 5 MB in all. The extension’s other frames hear store.changed. */
    set(params?: Params): Promise<any>
    /** Removes a stored value: {key, scope}. */
    remove(params?: Params): Promise<any>
    /** The stored keys: {scope, prefix}. */
    keys(params?: Params): Promise<any>
  }
  settings: {
    /** The extension's settings, as the user set them or by default. */
    get(params?: Params): Promise<any>
  }
  net: {
    /** A request to a listed host, over https: {url, method, headers, body, secret}. GET and HEAD answer at once; any other method asks the user in the app’s dialog first. A secret fills its header and never comes back. Answers {status, url, headers, body, base64}. Needs the permission hosts. */
    fetch(params?: Params): Promise<any>
  }
  secrets: {
    /** Which of its secrets the user typed in: answers {set: [names]}. Needs the permission hosts. */
    status(params?: Params): Promise<any>
    /** Opens the app’s dialog where the user types a secret in: {name}; answers {set}. Needs the permission hosts. Only after a click or key in the frame. */
    ask(params?: Params): Promise<any>
  }
  files: {
    /** A declared folder's files, in the picked project: {folder, path, deep}. Answers {entries: [{path, dir, size, modified, href}], truncated}; 2,000 entries at most; href loads the file in a frame. Needs the permission folders. */
    list(params?: Params): Promise<any>
    /** Reads a file of a declared folder: {folder, path}. Answers {path, size, modified, href, text} or data (base64) for one that is not text; 2 MB at most. Needs the permission folders. */
    read(params?: Params): Promise<any>
    /** Writes a file of a declared folder, making its folders: {folder, path, text} or data (base64). No dot files, only the file types the app serves, 2 MB at most; refused in read-only mode. Needs the permission folders. */
    write(params?: Params): Promise<any>
    /** files.changed when a file of a declared folder comes, changes or goes: {folder}. Needs the permission folders. */
    watch(params?: Params): Promise<any>
  }
  terminal: {
    /** Opens a terminal in the picked project (else the home folder) with one line typed in and not run: {line, title}; the user presses Enter. Answers {id}. Needs the permission terminal. Only after a click or key in the frame. */
    open(params?: Params): Promise<any>
  }
}

export declare const forge: Forge
/** The hello and the port, once the app answered; forge uses it. */
export declare function connect(): Promise<{ hello: Hello; port: MessagePort }>

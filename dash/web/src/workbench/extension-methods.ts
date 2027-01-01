// The workbench's own methods of the bridge (Contract 2 of the extensions plan), as one extension
// frame's BridgeHost runs them: what the frame may read of the app (runs, the picked project and run)
// and do in it (open a panel, a toast, a status item, Start a run with a goal, a link, a copy, a key),
// and its panel's own state. The broker has allowed each call that needs a permission before it gets
// here (lib/bridge-host.ts). What makes a page an app of its own is extension-app-methods.ts.
import type { DockviewPanelApi } from 'dockview-react'
import { LAMP_WORDS, type LampState } from '@/components/forge/states'
import { lands } from '@/lib/acts'
import { BRIDGE_VERSION } from '@/lib/bridge'
import { LIMITS } from '@/lib/bridge-api'
import { BridgeError, cut, flag, shownText, sizeOf, text, type BridgeHost, type CallContext, type PageMethods, type Params } from '@/lib/bridge-host'
import { frameTheme, type FrameTheme } from '@/lib/bridge-theme'
import { copyText } from '@/lib/clipboard'
import { extensionNotice } from '@/lib/extension-notices'
import { openersOf } from '@/lib/extension-openers'
import { setStatus } from '@/lib/extension-status'
import { listedExtensions, secretPlace, type Extension } from '@/lib/extensions'
import { repoOf, RunDetail, RunList } from '@/lib/forge'
import type { ForgeData } from '@/lib/forgedata'
import { hasKeys } from '@/lib/frame-input'
import { named, unseen } from '@/lib/hidden'
import { RUN_KEY } from '@/lib/live'
import { openOutside } from '@/lib/outside'
import { runTitle } from '@/lib/runview'
import { keysAgain } from '@/lib/pressed'
import { detailIn, runIn } from '@/lib/run-repos'
import { openTerminal, showTerminal } from '@/lib/terminals'
import type { AskFunction } from '@/lib/ask'
import { Checkout, checkoutPath } from '@/lib/checkout'
import type { CommandState } from '@/lib/commands'
import { actResult, askAction, askControl } from '@/lib/extension-act'
import { brokerCall } from '@/lib/extension-broker'
import type { ContextItem } from '@/lib/chat-desk'
import type { SlotContext } from '@/lib/extension-pieces'
import { askFetch, askSecret } from '@/lib/extension-prompts'
import type { PrefsStore } from '@/lib/prefs'
import type { Shape } from '@/lib/shape'
import type { Socket } from '@/lib/socket'
import { takeGoal, type Goal } from '@/panels/take-goal'
import { appMethods, askedOf, goTo, pickFor, projectFor, resultOf, rootOf } from './extension-app-methods'
import { backWith, chatBeside } from './chat-ways'
import { contextOf, openedWith } from './extension-frames'
import { pictureMethods } from './extension-pictures'
import { frameName, MAX_DOCUMENT, MOST_DOCUMENTS } from './documents'
import { isPanelId } from './panels'
import { keysFree } from './panel-focus'
import { frameChords, type Chord } from './keys'
import { extensionPanelId, isExtensionPanel, registry, type ExtensionPanelDef } from './registry'
import { leaveFrame, leaveInline } from './frame-tab'
import { openFileWith, openPageWith } from './press-piece'
import type { Picked } from './selection'
import type { WorkbenchStore } from './store'

// FrameProject is the picked project, as a frame sees it: missing while its folder is not there.
export interface FrameProject {
  id: string
  name: string
  root: string
  missing?: true
}

// FramePiece is what a frame in one of the app's own panels is there (Contract 10): a section, or the page
// of the panel a composer opened to pick something in.
export interface FramePiece {
  id: string // the piece's id in the manifest
  slot: string
  kind: 'section' | 'provider'
  panel?: string // the panel whose page a provider shows
  fit: boolean // the frame is as high as its page (pieces.resize)
  context: () => SlotContext // what the slot is about now
  // onContext calls listener when the slot is about something else; it answers the unsubscribe.
  onContext: (listener: () => void) => () => void
  resize?: (height: number, busy: boolean) => void // busy while the page waits for what it shows
  pick?: (items: ContextItem[]) => void
}

// FrameEnv is what the methods of one frame reach.
export interface FrameEnv {
  key: string // the extension's key
  id: string // its id
  panel: string // the panel's id in the extension
  face?: string // what its face is kept under (lib/panel-face.ts), when that is not the panel's own
  document?: () => string | undefined // what a panel is about that is open for one document (documents.ts)
  extension: () => Extension | undefined // as the list has it now
  data: ForgeData
  store: WorkbenchStore
  prefs: PrefsStore
  api?: DockviewPanelApi // its panel; none for a piece or the background page
  params?: () => Record<string, unknown> | undefined // what the layout keeps with that panel, its state among it
  piece?: FramePiece
  frame: () => HTMLIFrameElement | null
  project: () => FrameProject | null
  // projectRoot is the root the broker is told: the picked project's, when its folder is there.
  projectRoot?: () => string
  // projectAt is the project with that root folder, for a call that works in another than the picked one.
  projectAt?: (root: string) => FrameProject | null
  // projects are all that the app knows; undefined until it has read them.
  projects?: () => FrameProject[] | undefined
  // lookAgain has forge look again whether the projects' folders are there, and ends when that is known; onProject tells
  // what changed.
  lookAgain?: () => Promise<unknown>
  // ask opens the confirm dialog (an action that changes something); a page nobody sees has none.
  ask?: AskFunction
  host?: () => BridgeHost | null // the frame's own end of the bridge, once it is there
  socket?: Socket
  readOnly?: () => boolean
  // onProject calls listener when the picked project changes; it answers the unsubscribe.
  onProject: (listener: () => void) => () => void
}

export interface HelloParams {
  version: number
  extension: { id: string; name: string; version?: string }
  panel: string
  nonce?: string
  theme: FrameTheme
  permissions: Record<string, unknown>
  settings: Record<string, unknown>
  capabilities: readonly string[]
  read_only: boolean
  visible?: boolean
  keys: Chord[]
  document?: string
  context?: unknown
  from?: string
  piece?: Pick<FramePiece, 'id' | 'slot' | 'kind' | 'fit'>
  project?: FrameProject | null
  selection?: Picked
}

const MAX_FOLLOWS = 8

// The panel name a background page's hello carries.
export { BACKGROUND } from './extension-frames'

// isWithout says that a page which is about a project has none, or one whose folder is gone (WithoutProject.tsx).
function isWithout(env: FrameEnv): boolean {
  const project = env.project()
  return (!project || !!project.missing) && !!env.extension()?.manifest?.panels?.some((one) => one.id === env.panel && one.needs === 'project')
}

// panelOf is the frame's panel: a piece and a background page have none, so no panel state either.
function panelOf(env: FrameEnv): DockviewPanelApi {
  if (!env.api) throw new BridgeError('unavailable', `${env.piece ? 'a piece' : 'a background page'} has no panel state: keep it in the store`)
  return env.api
}

// stateOf is the state that a page has its panel keep (state.set).
export function stateOf(params: Params): unknown {
  if (!('state' in params)) throw new BridgeError('invalid', 'state.set takes {state}: any JSON value')
  if (sizeOf(params.state) > LIMITS.state) throw new BridgeError('too_large', "a panel's state is 64 KB at most: keep the rest in the store")
  return params.state
}

// appKeys are the keys a page hands on: the app's own, and those that extensions have for their commands.
export const appKeys = (): Chord[] => [...frameChords(), ...registry.commands().flatMap(({ chord }) => chord ?? [])]

// helloParams is the hello: nothing secret, and the picked project and run only with runs granted.
export function helloParams(env: FrameEnv, nonce?: string): HelloParams {
  const e = env.extension()
  const permissions = (e?.manifest?.permissions ?? {}) as Record<string, unknown>
  const hello: HelloParams = {
    version: BRIDGE_VERSION,
    extension: { id: env.id, name: e?.name ?? env.id, version: e?.version },
    panel: env.piece?.panel ?? env.panel,
    theme: frameTheme(),
    permissions,
    settings: e?.settings ?? {},
    capabilities: e?.manifest?.capabilities ?? [],
    read_only: env.readOnly?.() ?? false,
    keys: appKeys(),
  }
  if (nonce) hello.nonce = nonce
  if (env.piece) {
    const { id, slot, kind, fit, context } = env.piece
    hello.piece = { id, slot, kind, fit }
    hello.context = context()
  } else if (nonce) {
    // What ui.open or a piece opened the panel with, while it was closed.
    Object.assign(hello, contextOf(env.key, (env.api && frameName(env.api.id)) ?? env.panel))
  }
  if (env.api) hello.visible = env.api.isVisible
  const document = env.document?.()
  if (document) hello.document = document
  if (permissions.runs) {
    hello.project = env.project()
    hello.selection = env.store.selection.get()
  }
  return hello
}

// live is a topic's answer once it came: it waits for the first, as a panel shows "loading" until then.
function live<T>(data: ForgeData, topic: string, shape: Shape<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    let stop = () => {}
    const look = () => {
      const now = data.answer(topic)
      if (!now) return false
      queueMicrotask(() => stop())
      if (now.value !== undefined) resolve(now.value as T)
      else reject(new BridgeError('unavailable', now.error ?? 'forge did not answer'))
      return true
    }
    stop = data.watch(topic, shape as Shape<unknown>, look)
    signal.addEventListener('abort', () => {
      stop()
      reject(new BridgeError('cancelled', 'the call was cancelled'))
    })
    look()
  })
}

// What started a run is a chat of the person's own: an extension that is told of the run is not told which. A run in several
// repositories is told as the project has it that the page is about.
const untold = <T extends { origin?: unknown }>({ origin: _chat, ...run }: T): Omit<T, 'origin'> => run
const listFor = (list: RunList, project: string) => ({ ...list, runs: list.runs.map((run) => untold(runIn(run, project))) })
const detailFor = (run: RunDetail, project: string) => untold(detailIn(run, project))

function runKey(params: Params, name = 'run'): string {
  const run = params[name]
  if (typeof run !== 'string' || !RUN_KEY.test(run)) throw new BridgeError('invalid', `${name} is a run's key, as runs.list gives it`)
  return run
}

// A branch's name, as git takes one, with no letter that does not show; and a commit's whole one.
const BRANCH = /^(?!-)[^\s~^:?*[\\\p{C}]+$/u
const COMMIT = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/

const LAMPS = new Set(Object.keys(LAMP_WORDS))

function lamp(params: Params): LampState | undefined {
  const value = params.lamp
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'string' || !LAMPS.has(value)) throw new BridgeError('invalid', `lamp is one of ${[...LAMPS].join(', ')}`)
  return value as LampState
}

const samePick = (a: Picked, b: Picked) => a.run === b.run && a.task === b.task

// openFile opens a file of the project on the page of another extension that is for its kind: the one named by
// with, or the first.
function openFile(env: FrameEnv, params: Params, call: CallContext): unknown {
  const file = text(params, 'file', 1024)
  const wanted = text(params, 'with', 64, false)
  const openers = openersOf(listedExtensions(), file, env.id)
  const opener = wanted ? openers.find((o) => o.extension === wanted) : openers[0]
  if (!opener) throw new BridgeError('unavailable', wanted ? `${wanted} is not on, or does not open such a file` : `no other extension that is on opens ${file}`)
  return goTo(env, call, opener.panel, `${file.split('/').pop()} opens in ${opener.title}`, () => {
    void openFileWith(env.store, opener, { file, project: projectFor(env, call) })
  })
}

// pageOf is a page of another extension, when that is on and has it.
function pageOf(extension: string, panel: string): ExtensionPanelDef | undefined {
  const def = registry.get(extensionPanelId(extension, panel))
  return isExtensionPanel(def) && def.extensionKey && !def.chat ? def : undefined
}

// openersNow is all that ui.openers answers from, as text: once it differs, every frame hears openers.changed.
export const openersNow = () =>
  JSON.stringify([
    registry.panels().flatMap((p) => (isExtensionPanel(p) ? [[p.id, p.title, p.icon, p.extensionName]] : [])),
    listedExtensions().flatMap((e) => (e.state === 'on' && e.manifest?.app?.opens ? [[e.id, e.manifest.app.opens]] : [])),
  ])

// openAcross opens a page of another extension, about the same project. The page hears whose words the context is:
// <extension>/<page>.
function openAcross(env: FrameEnv, params: Params, call: CallContext): unknown {
  const extension = text(params, 'extension', 64)
  const panel = text(params, 'panel', 128)
  const page = pageOf(extension, panel)
  if (!page) throw new BridgeError('unavailable', `${extension} is not on, or has no page ${panel}`)
  if (sizeOf(params.context) > LIMITS.state) throw new BridgeError('too_large', 'a context is 64 KB at most')
  const at = { key: page.extensionKey!, page: panel, panel: page.id }
  return goTo(env, call, page.id, `${page.extensionName ?? page.title} has something to show`, () => {
    void openPageWith(env.store, at, params.context, `${env.id}/${env.piece?.id ?? env.panel}`, projectFor(env, call))
  })
}

// openInTab opens a document of the extension's own in a tab of its own, or goes to the tab that it has. With tab: false it
// makes none: the page itself opens where the document has no tab.
function openInTab(env: FrameEnv, params: Params, call: CallContext): unknown {
  const panel = text(params, 'panel', 128)
  const page = registry.get(extensionPanelId(env.id, panel))
  if (!isExtensionPanel(page) || page.chat) throw new BridgeError('invalid', `the extension has no page ${panel}: a document opens in one of its pages`)
  const of = { document: text(params, 'document', MAX_DOCUMENT), project: rootOf(env, call) }
  const title = shownText(params, 'title', 120, false) || of.document.split('/').pop()!
  const only = !flag(params, 'tab', true)
  if (sizeOf(params.context) > LIMITS.state) throw new BridgeError('too_large', 'a context is 64 KB at most')
  if (!only && !env.store.mayOpen(page.id, of)) throw new BridgeError('busy', `${MOST_DOCUMENTS} are open in tabs of their own already: close one first`)
  return goTo(env, call, page.id, only ? `${page.title} has something to show` : `${title} is there to open`, (here) => {
    pickFor(env, call)
    const id = env.store.openDocument(page.id, of, { title, beside: here ? env.api?.id : undefined, only })
    if (params.context !== undefined) openedWith(env.key, id ? frameName(id)! : panel, params.context, env.piece?.id ?? env.panel)
  })
}

// ranOf is a change the user was asked for, as its call's answer: what it printed, or why it did not run to its end.
function ranOf(state: CommandState | undefined) {
  if (!state) throw new BridgeError('cancelled', 'the user did not run it')
  if (state.state === 'error') throw new BridgeError('unavailable', state.detail ?? 'it could not start')
  if (state.state === 'timeout') throw new BridgeError('timeout', state.detail ?? 'its time ran out')
  return actResult(state)
}

export function frameMethods(env: FrameEnv): PageMethods {
  const follows = new Set<string>()
  const name = () => env.extension()?.name ?? env.id

  // startOf is where a new run begins whose goal a page writes: in the frame's project, the one its panels show, or on the
  // work of the run it says, while that is on the branch forge gathered it on. That branch stands for its run too. Any
  // other is only told of, as a run starts from the one that is checked out, and so is a commit that it lacks: one of the
  // branch that the goal is about, else of the one that is checked out now.
  const startOf = async (params: Params, call: CallContext): Promise<Omit<Goal, 'goal'>> => {
    const said = params.after !== undefined && params.after !== null
    const branch = text(params, 'branch', 250, false)
    if (branch && !BRANCH.test(branch)) throw new BridgeError('invalid', 'branch is the name of a branch')
    const commit = text(params, 'commit', 64, false)
    if (commit && !COMMIT.test(commit)) throw new BridgeError('invalid', 'commit is the whole name of a commit: 40 or 64 of 0-9 and a-f')
    const repo = rootOf(env, call)
    const of = branch || (commit && repo ? (await live(env.data, checkoutPath(repo, { files: false, commit }), Checkout, call.signal).catch(() => null))?.branch : '')
    const here = { repo, branch, newest: commit && of ? { branch: of, commit } : null }
    const id = /^forge\/(.+)-integration$/.exec(branch)?.[1]
    const key = said ? runKey(params, 'after') : id && (await live(env.data, 'runs', RunList, call.signal)).runs.find((run) => run.run_id === id)?.key
    if (!key) return here
    const run = runIn(await live(env.data, `run:${key}`, RunDetail, call.signal), repo)
    // What was merged on a server alone is not in the branch here yet, and the run's own has it.
    if (run.landed && !run.landed.remote) return { repo: repoOf(run), branch: run.landed.branch ?? '' }
    if (run.kind === 'solo') return { repo }
    if (lands(run)) return { repo: repoOf(run), after: { key, title: runTitle(run) } }
    if (said) throw new BridgeError('unavailable', 'That run is not done. A new one can go on from its work once every task is in')
    return here
  }

  return {
    ...appMethods(env),

    hello: () => helloParams(env),

    'runs.list': async (_params, call) => listFor(await live(env.data, 'runs', RunList, call.signal), rootOf(env, call)),

    'runs.get': async (params, call) => detailFor(await live(env.data, `run:${runKey(params)}`, RunDetail, call.signal), rootOf(env, call)),

    ...pictureMethods(env.data, async (params, call) => ({ run: await live(env.data, `run:${runKey(params)}`, RunDetail, call.signal), project: rootOf(env, call) })),

    'runs.follow': (params, call: CallContext) => {
      const run = params.run === undefined || params.run === null ? null : runKey(params)
      const on = flag(params, 'on', true)
      const topic = run ? `run:${run}` : 'runs'
      if (!on) {
        follows.delete(topic)
        call.keep(`follow:${topic}`, null)
        return { following: [...follows] }
      }
      if (!follows.has(topic) && follows.size >= MAX_FOLLOWS) throw new BridgeError('busy', `a frame follows ${MAX_FOLLOWS} at most: stop one first`)
      follows.add(topic)
      let last: unknown
      const send = () => {
        const now = env.data.answer(topic)
        if (now?.value === undefined || now.value === last) return
        last = now.value
        const project = rootOf(env, call)
        call.emit('runs.changed', run ? { run, detail: detailFor(now.value as RunDetail, project) } : { runs: listFor(now.value as RunList, project).runs })
      }
      call.keep(`follow:${topic}`, env.data.watch(topic, (run ? RunDetail : RunList) as Shape<unknown>, send))
      send()
      return { following: [...follows] }
    },

    'project.get': (_params, call) => {
      if (call.scope) {
        const root = call.scope.project
        return env.projectAt?.(root) ?? (root ? { id: '', name: root.split(/[\\/]/).filter(Boolean).pop() ?? root, root } : null)
      }
      let last = JSON.stringify(env.project())
      call.keep(
        'project',
        env.onProject(() => {
          const now = env.project()
          if (JSON.stringify(now) === last) return
          last = JSON.stringify(now)
          call.emit('project.changed', now)
        }),
      )
      if (env.project()?.missing) void env.lookAgain?.() // its folder may be back
      return env.project()
    },

    'projects.list': async () => {
      if (!env.projects?.()) await env.lookAgain?.()
      return { projects: env.projects?.() ?? [] }
    },

    'selection.get': (_params, call) => {
      const selection = env.store.selection
      let last = selection.get()
      call.keep(
        'selection',
        selection.subscribe(() => {
          const now = selection.get()
          if (samePick(now, last)) return
          last = now
          call.emit('selection.changed', now)
        }),
      )
      return last
    },

    // scope.get (Z18): a tab with a scope is on the page of one project or one run, which the page
    // picks; the same tab is on every such page, so it hears when the page shows another. A piece is about
    // what its slot is: a run where it has one, else a project.
    'scope.get': (_params, call) => {
      const { piece } = env
      const scope = piece ? (piece.context().run ? 'run' : 'project') : (registry.get(extensionPanelId(env.id, env.panel))?.scope ?? null)
      const now = () => {
        if (scope === 'project') return { scope, project: env.project() }
        if (piece) return { scope, run: piece.context().run ?? null }
        if (scope === 'run') return { scope, run: env.store.runInScope() }
        return { scope: null }
      }
      let last = JSON.stringify(now())
      const changed = () => {
        const value = now()
        if (JSON.stringify(value) === last) return
        last = JSON.stringify(value)
        call.emit('scope.changed', value)
      }
      if (scope) {
        const stops = piece ? [env.onProject(changed), piece.onContext(changed)] : [env.onProject(changed), env.store.selection.subscribe(changed), env.store.history.subscribe(changed)]
        call.keep('scope', () => stops.forEach((stop) => stop()))
      }
      return now()
    },

    'selection.pick': async (params, call) => {
      const run = runKey(params)
      const task = params.task === undefined || params.task === null ? null : text(params, 'task', 128)
      if (!(await call.here())) throw new BridgeError('unavailable', 'the picked run is the user’s: a page picks one for them when they press something in it')
      if (task) env.store.selection.pickTask(task, run)
      else env.store.selection.pickRun(run)
      return env.store.selection.get()
    },

    'ui.openers': (params) => {
      const plain = (icon: string) => (icon.startsWith('url:') ? 'blocks' : icon.replace(/^kit:/, '')) // as a page names it
      if (params.extension !== undefined) {
        const page = pageOf(text(params, 'extension', 64), text(params, 'panel', 128))
        return { openers: page ? [{ id: page.extension, title: page.extensionName ?? page.title, icon: plain(page.icon) }] : [] }
      }
      return { openers: openersOf(listedExtensions(), text(params, 'file', 1024), env.id).map((o) => ({ id: o.extension, title: o.title, icon: plain(o.icon) })) }
    },

    'ui.open': (params, call) => {
      if (params.file !== undefined) return openFile(env, params, call)
      if (params.extension !== undefined && params.extension !== env.id) return openAcross(env, params, call)
      if (params.document !== undefined) return openInTab(env, params, call)
      const panel = text(params, 'panel', 128)
      const own = extensionPanelId(env.id, panel)
      const def = registry.get(own) ?? (isPanelId(panel) ? registry.get(panel) : undefined)
      if (!def) throw new BridgeError('invalid', `no panel ${panel}: name one of the extension's own panels, or one of the app's`)
      if (sizeOf(params.context) > LIMITS.state) throw new BridgeError('too_large', 'a context is 64 KB at most')
      return goTo(env, call, def.id, `${def.title} has something to show`, (here) => {
        pickFor(env, call)
        if (def.id === own && params.context !== undefined) openedWith(env.key, panel, params.context, env.piece?.id ?? env.panel)
        // Its own panel opens beside the one that asked, on the same page; any other where it belongs.
        if (here && def.id === own && env.api) env.store.openHere(def.id)
        else env.store.openPanel(def.id)
      })
    },

    // A notice often says what went wrong, in words that nobody has measured. Refused, they would be seen by nobody.
    'ui.toast': (params) => {
      const title = shownText(params, 'title', 200, true, cut)
      const description = shownText(params, 'description', 400, false, cut)
      // What goes wrong in a page that has no project is told by what the app shows in its place.
      if (lamp(params) === 'red' && isWithout(env)) return {}
      extensionNotice(env.id, { title, description: description ? `${description} · ${name()}` : name(), data: { lamp: lamp(params) } })
      return {}
    },

    'ui.status': (params) => {
      const words = shownText(params, 'text', 80, false).replace(/\s+/g, ' ').trim()
      setStatus({ extension: env.key, name: name(), text: words, lamp: lamp(params) })
      return {}
    },

    // act reaches the page only for an action that changes something (the broker ran a read itself):
    // the user is asked in the confirm dialog, which shows the exact line, and the call ends with it.
    act: async (params, call) => {
      const name = text(params, 'name', 64)
      const e = env.extension()
      const action = e?.manifest?.actions?.[name]
      const ask = env.ask
      if (!e || !action) throw new BridgeError('invalid', `there is no action ${JSON.stringify(name)}`)
      if (!ask) throw new BridgeError('unavailable', 'a background page cannot ask the user: a change is asked for from a panel')
      const fields = params.fields && typeof params.fields === 'object' && !Array.isArray(params.fields) ? (params.fields as Record<string, unknown>) : {}
      const project = rootOf(env, call)
      return ranOf(
        await askedOf(env, call, (pressed) => new Promise((onEnd) => askAction(ask, { key: env.key, extension: e.name, name, action, project, fields, unasked: true, pressed, onEnd }))),
      )
    },

    // runs.control reaches the page once the broker found the kind on the extension's list.
    'runs.control': async (params, call) => {
      const kind = text(params, 'kind', 64)
      const e = env.extension()
      const ask = env.ask
      if (!e) throw new BridgeError('unavailable', 'the extension is not on')
      if (!ask) throw new BridgeError('unavailable', 'a background page cannot ask the user: a run control is asked for from a panel')
      return ranOf(await askedOf(env, call, (pressed) => new Promise((onEnd) => askControl(ask, { key: env.key, extension: e.name, kind, params, pressed, onEnd }))))
    },

    // net.fetch reaches the page only for a request that changes something (the broker sent a read
    // itself): the user sees it in the app's dialog, and the page sends it again, confirmed.
    'net.fetch': async (params, call) => {
      const e = env.extension()
      if (!e) throw new BridgeError('unavailable', 'the extension is not on')
      if (!env.ask) throw new BridgeError('unavailable', 'a background page cannot ask the user: a change is asked for from a panel')
      const method = text(params, 'method', 8).toUpperCase()
      const url = text(params, 'url', 8192)
      const body = typeof params.body === 'string' ? params.body : undefined
      const secretName = typeof params.secret === 'string' ? params.secret : ''
      const secret = secretName ? (e.manifest?.secrets?.[secretName]?.title ?? secretName) : undefined
      const sent = await askedOf(env, call, (pressed) => askFetch({ extension: e.name, method, url, body, secret, unasked: !pressed }, call.signal))
      if (!sent) throw new BridgeError('cancelled', 'the user did not send it')
      return resultOf(await brokerCall(env.key, rootOf(env, call), 'net.fetch', params, { signal: call.signal, confirmed: true }))
    },

    // secrets.ask opens the app's box for one of its secrets; the frame learns only whether one is kept.
    'secrets.ask': async (params, call) => {
      const e = env.extension()
      const secretName = text(params, 'name', 64)
      const secret = e?.manifest?.secrets?.[secretName]
      if (!e || !secret) throw new BridgeError('invalid', `there is no secret ${JSON.stringify(secretName)} in the manifest`)
      const set = await askSecret(
        {
          extension: e.name,
          key: env.key,
          project: e.project ?? '',
          name: secretName,
          title: secret.title,
          header: secret.header,
          place: secretPlace(secret, e.manifest?.local),
          set: !!e.secrets_set?.includes(secretName),
        },
        call.signal,
      )
      return { set: set || !!e.secrets_set?.includes(secretName) }
    },

    // terminal.open: the user's shell, in the picked project, with a line typed in; nothing runs until
    // the user presses Enter there.
    'terminal.open': async (params) => {
      const line = text(params, 'line', 1000)
      // eslint-disable-next-line no-control-regex
      if (/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(line)) throw new BridgeError('invalid', 'line is one line, with no control character')
      const hidden = unseen(line)
      if (hidden.length) throw new BridgeError('invalid', `line has letters that do not show, so the user could not read what they run: ${named(hidden)}`)
      const title = shownText(params, 'title', 80, false) || line.split(' ')[0]
      const free = keysFree()
      const info = await openTerminal({ typed: line, dir: env.projectRoot?.() || undefined, title: `${title} · ${name()}` })
      env.store.openPanel('terminals')
      showTerminal(info.id, free())
      return { id: info.id }
    },

    'ui.start_run': async (params, call) => {
      const next = { goal: text(params, 'goal', 10_000), ...(await startOf(params, call)) }
      return goTo(env, call, 'start-run', 'A goal for a new run is ready', () => {
        const begin = () => {
          takeGoal(env.prefs, next)
          env.store.begin()
        }
        // A chat that stands beside the page and came from Forge goes back to it, with the goal in its composer.
        const chat = next.after || next.branch ? undefined : chatBeside(env.store, env.id, next.repo ?? '')
        if (chat) void backWith(env.store, chat, next.goal).then((went) => went || begin())
        else begin()
      })
    },

    'ui.open_url': (params) => {
      const raw = text(params, 'url', 4096)
      let url: URL
      try {
        url = new URL(raw)
      } catch {
        throw new BridgeError('invalid', 'url is an address: https://...')
      }
      if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new BridgeError('invalid', 'url is an http or https address')
      openOutside(url.href)
      return {}
    },

    'ui.copy': async (params) => {
      await copyText(text(params, 'text', LIMITS.message))
      return {}
    },

    'ui.key': (params) => {
      const frame = env.frame()
      // A key comes only from a frame the user is typing in.
      if (!frame || !hasKeys(frame)) throw new BridgeError('permission', 'ui.key comes only while the frame has the focus')
      const key = text(params, 'key', 32)
      const [ctrl, alt, shift, meta] = (['ctrl', 'alt', 'shift', 'meta'] as const).map((name) => flag(params, name, false))
      // A Tab at either end of the page goes on through the app's page, from where the frame shows.
      if (key === 'Tab' && !ctrl && !alt && !meta) {
        const dock = env.store.api
        keysAgain(frame.ownerDocument)
        return { handled: env.piece ? leaveInline(frame, shift) : !!dock && leaveFrame(dock, frame, shift) }
      }
      const event = new KeyboardEvent('keydown', {
        key,
        code: text(params, 'code', 32, false),
        ctrlKey: ctrl,
        altKey: alt,
        shiftKey: shift,
        metaKey: meta,
        repeat: flag(params, 'repeat', false),
        bubbles: true,
        cancelable: true,
      })
      frame.dispatchEvent(event)
      return { handled: event.defaultPrevented }
    },

    'state.get': () => {
      panelOf(env)
      return { state: env.params?.()?.state ?? null }
    },

    'state.set': (params) => {
      const api = panelOf(env)
      api.updateParameters({ ...env.params?.(), state: stateOf(params) })
      return {}
    },
  }
}

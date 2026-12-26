// The app's desktop window (dash/window: `forge dash open` starts it): a window of the system's own
// webview with no title bar, where the header is the title bar. The header drags the window and a double
// click on it maximises the window; on Linux and Windows the window's buttons stand at its end
// (WindowControls) and the page's edges resize it, but where a Linux desktop draws an edge beside the window,
// while macOS keeps its own buttons, inset in the header, and its own edges.
//
// The window puts a bridge in the page once it has loaded, window._wails.invoke(message), and says so
// with the event wails:runtime-config-ready. The page sends it Wails' own messages (wails:drag,
// wails:resize:<edge>, wails:drag:doubleclick), the window's events, bare names (forge:window:...), and
// words: the colour under everything (forge:ground:#rrggbb), what the menu bar of a Mac shows
// (forge:menu:{...}, forge:projects), what becomes of the program (forge:quit...), what the system is to notify
// (forge:notes:<key>:{...}), which files were dropped (forge:files:<key>:...), that the person is to pick a folder
// (forge:folder:<key>:{...}) and which file they want to see where it lies (forge:show:<key>:...).
// The window tells the page its state through window.__forgeWindowState, and asks something of it, or answers it, through
// window.__forgeCommand. The window's side is dash/window/page.go.
import { useSyncExternalStore } from 'react'
import { goesWithSystem } from '@/theme/theme'
import { watchTheme } from './bridge-theme'
import { returnFocus } from './frame-focus'
import { watchMouse } from './own-mouse'
import { pinchAt, type Pinch } from './pinches'

export type DesktopOS = 'darwin' | 'linux' | 'windows'

// The window's state, as the window tells it.
export interface WindowState {
  maximised: boolean
  fullscreen: boolean
  framed?: boolean // the system draws an edge beside the window that resizes it, so the page needs none (Linux)
  behind?: boolean // another window is in front: index.css
  canStart?: boolean // it can start an app that has stopped again (workbench/AppGone.tsx)
  notStarted?: string // why it did not, the last time
  notes?: NotificationPermission // what the system lets it notify; not there where the window shows none itself
  folders?: boolean // it knows the system's dialog for a folder (askForFolder) and its file manager (showPlace)
}

// What the window asks of the page: an item of the menu bar, in the words of the page's keys (workbench/window-menu.ts),
// Quit (workbench/Quit.tsx), or a notification of the system's that the person pressed (system-notes.ts), by its id. With the
// kinds files, shown and folder it answers the page (droppedPaths, showPlace, askForFolder). With pinch it tells of two fingers on
// a trackpad, where the webview does not.
export interface WindowAsk extends Partial<Pinch> {
  kind: string
  id?: string
  paths?: string[]
  unasked?: boolean
  why?: string
}

// What the page says of the system's notifications: ask the person whether Forge may, show one, take some back, open the
// place where the person can change what they said.
export interface NotesWord {
  ask?: true
  show?: { id: string; title: string; body?: string }
  gone?: string[]
  settings?: true
}

// What the menu bar and the Dock of a Mac show of the page.
export interface MenuState {
  can: string[] // what the page can do now, in the words of dash/window/menu.json (needs)
  shown: string[] // what of it is shown, so that an item says Hide
  waiting: number // how many things wait for the person
  stopped?: boolean // the app behind the page has stopped
}

export interface Desktop extends WindowState {
  os: DesktopOS
}

type Invoke = (message: string) => void

declare global {
  interface Window {
    _wails?: { invoke?: Invoke; environment?: { OS?: string }; handlePlatformFileDrop?: (paths: string[], number: number) => void }
    webkit?: { messageHandlers?: { external?: unknown } }
    chrome?: { webview?: { postMessageWithAdditionalObjects?: (message: string, files: File[]) => void } }
    __forgeWindowState?: (state: Partial<WindowState> & { key?: string }) => void
    __forgeCommand?: (ask: WindowAsk) => void
  }
}

export type WindowCommand = 'minimise' | 'maximise' | 'close'

// What becomes of the program: the page takes care of Quit, it asks the person something, so that a closed window comes
// back, the app has ended and its window goes with it, and a stopped app is wanted back. And that the list of projects is
// another one, which stands in the menu bar and the Dock of a Mac too.
export type WindowWord = 'took' | 'front' | 'quit' | 'start' | 'projects'

const SETTLED = 150 // ms

let current: Desktop | null = null
let invoke: Invoke | null = null
const listeners = new Set<() => void>()

function notify() {
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

// desktop is the window when the page is in the app's desktop window, else null.
export function desktop(): Desktop | null {
  return current
}

// inDesktop says whether the page is in the app's window. It knows from its first line on, as the tables of the keys want
// (workbench/keys.ts), long before the bridge is there: the system's webview has the way on which the bridge sends its
// messages, on Windows one name and on macOS and Linux another.
export function inDesktop(): boolean {
  return current !== null || !!window._wails || !!window.webkit?.messageHandlers?.external || !!window.chrome?.webview
}

export function useDesktop(): Desktop | null {
  return useSyncExternalStore(subscribe, desktop, () => null)
}

// windowCommand presses one of the window's buttons.
export function windowCommand(command: WindowCommand) {
  invoke?.(`wails:event:emit:forge:window:${command}`)
}

export function tellWindow(word: WindowWord) {
  invoke?.(`forge:${word}`)
}

// pageKey goes with what only the page may say. The window gives it to no extension, whose frame has the bridge too.
let pageKey = ''

// tellNotes says something of the system's notifications: what stands under Forge's name comes from Forge.
export function tellNotes(word: NotesWord) {
  if (pageKey) invoke?.(`forge:notes:${pageKey}:${JSON.stringify(word)}`)
}

// saysPaths says whether anybody here knows where a file is that a person drops on the page. A browser does not tell.
export function saysPaths(): boolean {
  return current?.os === 'windows' ? !!window.chrome?.webview?.postMessageWithAdditionalObjects : !!current && pageKey !== ''
}

// A question to the window goes with a number, which its answer brings back.
const questions = new Map<number, (answer: Pick<WindowAsk, 'paths' | 'why'>) => void>()
function answerTo(ask: (number: number) => void, within: number): Promise<Pick<WindowAsk, 'paths' | 'why'>> {
  return new Promise((resolve, reject) => {
    const number = crypto.getRandomValues(new Uint32Array(1))[0]! >>> 1
    const late = window.setTimeout(() => {
      questions.delete(number)
      reject(new Error('the window did not answer'))
    }, within)
    questions.set(number, (answer) => {
      window.clearTimeout(late)
      questions.delete(number)
      resolve(answer)
    })
    ask(number)
  })
}

// droppedPaths are the places of the files that were just dropped: the page itself hears no more of them than their names. On
// Windows they go to the window with the question, in words of Wails, which takes one number along and brings it back.
export async function droppedPaths(files: File[]): Promise<string[]> {
  const { paths } = await answerTo((number) => {
    if (current?.os === 'windows') window.chrome?.webview?.postMessageWithAdditionalObjects?.(`file:drop:${number}:0`, files)
    else invoke?.(`forge:files:${pageKey}:${number}`)
  }, 3_000)
  return paths ?? []
}

// showPlace has the system's file manager come forward and show the file or the folder at path, picked in the folder that it is
// in. It answers why it does not show: it is gone, or no file manager is there, which may take a while to start.
export async function showPlace(path: string): Promise<'gone' | 'none' | null> {
  const { why } = await answerTo((number) => invoke?.(`forge:show:${pageKey}:${number}:${path}`), 30_000).catch(() => ({ why: 'none' }))
  return why === 'gone' || why === 'none' ? why : null
}

// What the system's dialog for a folder says: what is asked for, what becomes of the folder, and the word on the key that takes
// it. It begins in the folder from, or at home.
export interface FolderQuestion {
  title: string
  about?: string
  use: string
  from: string
}

// askForFolder has the person pick a folder in the system's own dialog. It is null when they went back, and fails where the
// system showed none. There is one dialog at a time, and its answer is for the last who asked.
let folderAsked: { id: string; hear: (ask: WindowAsk) => void } | null = null
export function askForFolder(question: FolderQuestion): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const id = String(crypto.getRandomValues(new Uint32Array(1))[0])
    folderAsked = { id, hear: ({ paths, unasked }) => (unasked ? reject(new Error('the system showed no dialog for a folder')) : resolve(paths?.[0] ?? null)) }
    invoke?.(`forge:folder:${pageKey}:${JSON.stringify({ id, ...question })}`)
  })
}

const hearers = new Set<(ask: WindowAsk) => void>()

// hearWindow hears what the window asks of the page.
export function hearWindow(hear: (ask: WindowAsk) => void): () => void {
  hearers.add(hear)
  return () => {
    hearers.delete(hear)
  }
}

// tellMenu says what the menu bar of a Mac shows of the page, and how many things wait, which the icon in the Dock or in the
// taskbar of Windows says. It does so once the page has stood still for a moment, and only what is new: the window takes what
// comes close together in any order.
let menu = ''
let menuSoon = 0
export function tellMenu(state: () => MenuState) {
  if (!current || current.os === 'linux') return
  window.clearTimeout(menuSoon)
  menuSoon = window.setTimeout(() => {
    const now = JSON.stringify(state())
    if (now === menu) return
    menu = now
    invoke?.(`forge:menu:${now}`)
  }, SETTLED)
}

function osOf(value: string | undefined): DesktopOS | null {
  return value === 'darwin' || value === 'linux' || value === 'windows' ? value : null
}

// watchDesktop looks for the window's bridge now and when the window says it is there, and takes the
// window's title bar, edges and menus on once it is.
export function watchDesktop(): () => void {
  let detach: (() => void) | null = null
  const look = () => {
    if (detach) return
    const bridge = window._wails
    const os = osOf(bridge?.environment?.OS)
    if (!os || typeof bridge?.invoke !== 'function') return
    invoke = (message) => bridge.invoke?.(message)
    detach = attach(os)
  }
  look()
  window.addEventListener('wails:runtime-config-ready', look)
  return () => {
    window.removeEventListener('wails:runtime-config-ready', look)
    detach?.()
    detach = null
    invoke = null
  }
}

// The colour of the page's ground (--fd-desk) as the window was last told it. The window opens in that colour next time,
// before the page is there, and shows it beside the page while it is made larger. The system's own parts of the window, such as
// its dialogs, are light or dark with it.
let ground = ''
// Comes after the colour of a page that is light or dark as the system is, which can change while the app is closed.
const SYSTEM = ':system'

function tellGround() {
  // A browser says every colour a theme can have this way; one that is not there at all has a 0 at its end.
  const parts = /^rgba?\((\d+), (\d+), (\d+)(?:, 0\.\d+)?\)$/.exec(getComputedStyle(document.body).backgroundColor)?.slice(1, 4)
  if (!parts) return
  const hex = parts.map((part) => Number(part).toString(16).padStart(2, '0')).join('')
  const said = `forge:ground:#${hex}${goesWithSystem() ? SYSTEM : ''}`
  if (said === ground) return
  ground = said
  invoke?.(said)
}

// watchGround tells it once the theme has stood still for a moment: a colour that somebody slides in the theme's editor
// changes a hundred times, and the window takes what comes close together in any order. That the theme goes with the system from
// now on it tells at once: until then the window has the page find the system as light or as dark as the theme was.
function watchGround(): () => void {
  let soon = 0
  ground = ''
  tellGround()
  const unwatch = watchTheme(() => {
    window.clearTimeout(soon)
    if (goesWithSystem() && !ground.endsWith(SYSTEM)) tellGround()
    else soon = window.setTimeout(tellGround, SETTLED)
  })
  return () => {
    window.clearTimeout(soon)
    unwatch()
  }
}

function attach(os: DesktopOS): () => void {
  current = { os, maximised: false, fullscreen: false }
  const root = document.documentElement
  root.dataset.desktop = os
  window.__forgeWindowState = (state) => {
    if (!current) return
    current = {
      os: current.os,
      maximised: state.maximised === true,
      fullscreen: state.fullscreen === true,
      framed: state.framed === true,
      canStart: state.canStart === true,
      notStarted: state.notStarted,
      notes: state.notes,
      folders: state.folders === true,
    }
    pageKey = state.key ?? ''
    if (current.fullscreen) root.dataset.windowFullscreen = ''
    else delete root.dataset.windowFullscreen
    if (state.behind) root.dataset.windowBehind = ''
    else delete root.dataset.windowBehind
    if (current.maximised || current.fullscreen) setEdge(null)
    notify()
  }
  window.__forgeCommand = (ask) => {
    const { kind, times = 1, x = 0, y = 0 } = ask
    if (kind === 'files' || kind === 'shown') questions.get(Number(ask.id))?.(ask)
    else if (kind === 'pinch') pinchAt(window, { times, x, y })
    else if (kind !== 'folder') for (const hear of [...hearers]) hear(ask)
    else if (ask.id === folderAsked?.id) folderAsked?.hear(ask)
  }
  const bridge = window._wails
  if (os === 'windows' && bridge) bridge.handlePlatformFileDrop = (paths, number) => questions.get(number)?.({ paths })
  menu = ''
  const options = { capture: true }
  window.addEventListener('mousedown', onMouseDown, options)
  window.addEventListener('mousemove', onMouseMove, options)
  window.addEventListener('mouseup', onMouseUp, options)
  window.addEventListener('click', onClick, options)
  window.addEventListener('dblclick', onDoubleClick)
  window.addEventListener('contextmenu', onContextMenu)
  const unwatchMouse = watchMouse() // after the title bar's own menu
  const unwatchGround = watchGround()
  notify()
  invoke?.('wails:event:emit:forge:window:ready')
  return () => {
    unwatchGround()
    window.removeEventListener('mousedown', onMouseDown, options)
    window.removeEventListener('mousemove', onMouseMove, options)
    window.removeEventListener('mouseup', onMouseUp, options)
    window.removeEventListener('click', onClick, options)
    window.removeEventListener('dblclick', onDoubleClick)
    window.removeEventListener('contextmenu', onContextMenu)
    unwatchMouse()
    window.clearTimeout(menuSoon)
    delete window.__forgeWindowState
    delete window.__forgeCommand
    if (bridge) delete bridge.handlePlatformFileDrop
    delete root.dataset.desktop
    delete root.dataset.windowFullscreen
    delete root.dataset.windowBehind
    setEdge(null)
    current = null
    pageKey = ''
    notify()
  }
}

// What a press on the title bar must leave alone: anything it would click, type in or pick.
const INTERACTIVE = [
  'a[href]',
  'button',
  'input',
  'select',
  'textarea',
  'label',
  'summary',
  '[contenteditable=""]',
  '[contenteditable="true"]',
  '[tabindex]:not([tabindex="-1"])',
  '[role="button"]',
  '[role="link"]',
  '[role="menuitem"]',
  '[role="menuitemradio"]',
  '[role="menuitemcheckbox"]',
  '[role="tab"]',
  '[role="radio"]',
  '[role="checkbox"]',
  '[role="switch"]',
  '[role="combobox"]',
  '[role="slider"]',
  '[role="option"]',
  '[role="textbox"]',
  '[data-window-control]',
].join(', ')

// titleBar says whether an event is on the title bar itself: inside [data-window-drag], and not in something of it that
// takes the click. What lies over the whole page behind a question or the palette ([data-scrim]) puts the title bar's
// keys out of reach, but not the window: there it is the title bar wherever that lies under it.
export function titleBar({ target, clientX: x, clientY: y }: Pick<MouseEvent, 'target' | 'clientX' | 'clientY'>): boolean {
  if (!(target instanceof Element)) return false
  if (target.matches('[data-scrim]')) {
    return [...document.querySelectorAll('[data-window-drag]')].some((bar) => {
      const { left, top, right, bottom } = bar.getBoundingClientRect()
      return x >= left && x < right && y >= top && y < bottom
    })
  }
  const bar = target.closest('[data-window-drag]')
  if (!bar) return false
  const control = target.closest(INTERACTIVE)
  return !control || !bar.contains(control)
}

// The edges that a window with nothing around it resizes by, on Windows and on some Linux desktops: 5px, and 15px along each
// side from a corner for the corner.
const EDGE = 5
const CORNER = 15

export type Edge = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw'

// edgeAt is the edge of a window width × height that the point (x, y) is on, if any.
export function edgeAt(x: number, y: number, width: number, height: number): Edge | null {
  const top = y < EDGE
  const bottom = y >= height - EDGE
  const left = x < EDGE
  const right = x >= width - EDGE
  if (!top && !bottom && !left && !right) return null
  const nearTop = y < CORNER
  const nearBottom = y >= height - CORNER
  const nearLeft = x < CORNER
  const nearRight = x >= width - CORNER
  if ((top && nearLeft) || (left && nearTop)) return 'nw'
  if ((top && nearRight) || (right && nearTop)) return 'ne'
  if ((bottom && nearLeft) || (left && nearBottom)) return 'sw'
  if ((bottom && nearRight) || (right && nearBottom)) return 'se'
  return top ? 'n' : bottom ? 's' : left ? 'w' : 'e'
}

function edgeOf(event: MouseEvent): Edge | null {
  if (!current || current.os === 'darwin' || current.framed || current.maximised || current.fullscreen) return null
  // The window's own buttons keep their corner: a press on Close closes.
  if (event.target instanceof Element && event.target.closest('[data-window-control]')) return null
  return edgeAt(event.clientX, event.clientY, window.innerWidth, window.innerHeight)
}

let edge: Edge | null = null

// setEdge shows the edge's cursor over the whole page (index.css), whatever is under the pointer.
function setEdge(next: Edge | null) {
  if (next === edge) return
  edge = next
  if (next) document.documentElement.dataset.windowEdge = next
  else delete document.documentElement.dataset.windowEdge
}

// A press arms a move (on the title bar) or a resize (on an edge); the first move with the button
// held starts it, so a click or a double click on the title bar stays one. The system then runs the
// move or the resize: the page may see no release.
let armed: 'move' | Edge | null = null
let moving = false
let writing: Element | null = null // what had the keyboard when the button went down

function onMouseDown(event: MouseEvent) {
  armed = null
  moving = false
  writing = document.activeElement
  if (event.button !== 0 || !current) return
  const at = edgeOf(event)
  if (at) {
    armed = at
    event.preventDefault()
    return
  }
  // The second press of a double click is the double click's, not a move's (Wails does the same).
  if (event.detail > 1 && current.os !== 'windows') return
  if (titleBar(event)) armed = 'move'
}

function onMouseMove(event: MouseEvent) {
  if (armed && event.buttons & 1) {
    // A press beside a field takes the keyboard from it. Moving the window is no reason to: one writes on afterwards.
    if (writing?.isConnected && document.activeElement === document.body && returnFocus(writing)) (writing as HTMLElement).focus({ preventScroll: true })
    // On Linux the window takes both words itself: dash/window/mouse_linux.go says why.
    if (current?.os === 'linux') invoke?.(`wails:event:emit:forge:window:${armed === 'move' ? 'move' : `resize:${armed}`}`)
    else invoke?.(armed === 'move' ? 'wails:drag' : `wails:resize:${armed}-resize`)
    armed = null
    moving = true
    setEdge(null)
    return
  }
  if (!(event.buttons & 1)) {
    armed = null
    moving = false
  }
  if (!moving) setEdge(edgeOf(event))
}

function onMouseUp() {
  armed = null
  moving = false
}

// A click that ends a move or a resize is not a click on what is under it.
function onClick(event: MouseEvent) {
  if (!moving) return
  moving = false
  event.preventDefault()
  event.stopPropagation()
}

function onDoubleClick(event: MouseEvent) {
  if (event.defaultPrevented || event.button !== 0 || !current || !titleBar(event)) return
  event.preventDefault()
  // macOS does what the system's setting for a double click on a title bar says.
  invoke?.(current.os === 'darwin' ? 'wails:drag:doubleclick' : 'wails:event:emit:forge:window:maximise')
}

// A right click on the title bar brings the window's own menu (Move, Minimise, Close), as on every window on Linux and
// Windows. What it brings elsewhere: own-mouse.ts.
function onContextMenu(event: MouseEvent) {
  if (event.defaultPrevented || !current || current.os === 'darwin' || !titleBar(event)) return
  event.preventDefault()
  invoke?.('wails:event:emit:forge:window:menu')
}

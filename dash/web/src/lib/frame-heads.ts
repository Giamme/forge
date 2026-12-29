// Firefox, and WebKit, which draws the app's own window on a Mac and on Linux, let a page of an extension take the keys by
// itself at any time, and tell the app of no press in it. There the app's own script tells, which the server puts at the
// head of each page with a word that no script of the page can read (internal/server/watch.js):
//
//	press          something in the page was pressed
//	key            a key was, while the page had the keys
//	focus, blur    its window got them, or lost them
//	tabbed         it lost them to a Tab, with which the browser goes on past the page's last control by itself
//	active         the answer to {forge: 'pressed?'}: a page inside it has them, and something there was pressed just now
//	idle, away     another: nothing was, or it doesn't have them
//
// A press is told before the focus that it brings. So a page that has the keys without a word of a press, and without the
// app having given them to it, took them by itself. What is typed there is meant for elsewhere: it counts for nothing
// (frame-input.ts), and the keys go back to what had them.
//
// A screen reader takes its user to a page just as silently. So whoever did nothing for a while, and has no hand on a
// mouse, stays where the keys went, and is taken to be there once they typed there for a while.
import { giveKeys, gotKeys, lostKeys, nameRight } from './active-frame'
import { isElement, isFrame } from './elements'
import { backInto, outOf } from './frame-focus'
import { frameAt, givenTo, hasKeys, inChrome, inSight, isAt, pressNoted } from './frame-input'
import { focusAgain, tookBack } from './over-frames'
import { inSteps } from './patience'
import { isTab } from './tab-key'

const WHILE = 5_000 // ms
const HANDS = 600_000 // ms for which somebody whose hand moved a mouse over the app is taken to see what it shows
const MOVES = 100 // ms at most between two places of a mouse that a hand moves: a screen reader has it jump
const TABBED = 1_000 // ms in which the browser goes on with a Tab into a frame, however busy it is
const ANSWERS = 200 // ms in which a page says whether it was pressed in. One without the app's script never does.
const TOO_OFTEN = 5 // times, one soon after the other: no accident any more
const HELD = ['Alt', 'AltGraph', 'CapsLock', 'Control', 'Fn', 'Meta', 'Shift'] // do nothing alone, and a screen reader's own keys have them

const WORDS = ['press', 'key', 'focus', 'blur', 'tabbed', 'active', 'idle', 'away'] as const
export type HeadWord = (typeof WORDS)[number]

// headWord is what the script at the head of a page says in a message; null when no such script says it, which shows word.
export function headWord(data: unknown, word: string | undefined): HeadWord | null {
  if (!word || inChrome() || !data || typeof data !== 'object') return null
  const said = data as { forge?: unknown; word?: unknown; what?: unknown }
  return said.forge === 'head' && said.word === word ? (WORDS.find((one) => one === said.what) ?? null) : null
}

let busyAt = 0 // when somebody last did something, in the app or in a frame: at first they opened the app
let handAt = -HANDS // when a hand last moved a mouse over the app
let tabAt = -TABBED
const had = new WeakMap<Document, HTMLElement | null>() // what lost the keys together with the app's page
const asked = new WeakMap<HTMLIFrameElement, () => void>() // ends the wait for its page's answer
const took = new WeakMap<HTMLIFrameElement, { times: number; at: number }>() // that its page did, one soon after the other
const typed = new WeakMap<HTMLIFrameElement, number>() // since when somebody types in a page that took them
const ends = new WeakMap<HTMLIFrameElement, () => void>()
const watched = new WeakSet<Window>()

// heedFrame has the app heed a frame's page: end is called when it does not stop taking the keys.
export function heedFrame(frame: HTMLIFrameElement, end: () => void) {
  ends.set(frame, end)
}

// watchKeys starts watching where the keys of a window of the app go: once per window.
export function watchKeys(win: Window & typeof globalThis = window) {
  if (watched.has(win)) return
  watched.add(win)
  if (inChrome()) return
  const doc = win.document
  nameRight(win)
  const { focus } = win.HTMLElement.prototype
  // What puts the keys back where they were, as a menu does once it closes, may find a frame there.
  win.HTMLIFrameElement.prototype.focus = function (how) {
    const give = () => giveKeys(this, () => focus.call(this, how))
    givenTo(this, true)
    give()
    // Firefox moves none into a frame as long as it tells the app's page of a key, as of the Tab that leads there: right after.
    if (!hasKeys(this)) win.setTimeout(() => isAt(this) && !hasKeys(this) && give())
  }
  win.addEventListener('pointerdown', () => (busyAt = performance.now()), true)
  win.addEventListener(
    'keydown',
    (event) => {
      if (isFrame(event.target) || HELD.includes(event.key)) return
      busyAt = performance.now()
      if (!isTab(event)) return
      tabAt = busyAt
      win.setTimeout(() => event.defaultPrevented && (tabAt = -TABBED))
    },
    true,
  )
  let [place, moved] = ['', -MOVES]
  const move = ({ pointerType, screenX, screenY }: PointerEvent) => {
    const to = `${screenX} ${screenY}`
    if (pointerType !== 'mouse' || to === place) return
    const now = performance.now()
    if (now - moved < MOVES) handAt = now
    place = to
    moved = now
  }
  win.addEventListener('pointermove', move, { capture: true, passive: true })
  let left: EventTarget | null = null
  const leaves = ({ target }: Event) => {
    left = target
    win.setTimeout(() => (left = null))
  }
  doc.addEventListener('focusout', leaves, true)
  doc.addEventListener('focusin', ({ target }) => isFrame(target) || (tabAt = -TABBED), true) // the Tab went there
  win.addEventListener('blur', () => {
    had.set(doc, isElement(left) && !isFrame(left) ? left : null)
    win.setTimeout(look, 0, doc)
  })
}

// look asks the page that has the keys whether it was pressed in.
function look(doc: Document) {
  const frame = doc.activeElement
  if (!isFrame(frame)) return
  if (!isAt(frame)) {
    if (tookBack(frame)) return again(frame)
    ledByTab(frame)
  }
  frame.contentWindow?.postMessage({ forge: 'pressed?' }, '*')
  if (!isAt(frame) && !asked.has(frame)) asked.set(frame, inSteps(ANSWERS, () => (answered(frame), giveBack(frame))))
}

// ledByTab says whether a Tab just led the keys to a frame that has them: each leads to one.
function ledByTab(frame: HTMLIFrameElement): boolean {
  if (performance.now() - tabAt >= TABBED || !inSight(frame)) return false
  tabAt = -TABBED
  givenTo(frame)
  return true
}

function answered(frame: HTMLIFrameElement) {
  asked.get(frame)?.()
  asked.delete(frame)
}

// hearHead takes what the head of a frame's page says, and answers whether somebody did something in it.
export function hearHead(frame: HTMLIFrameElement, what: HeadWord): boolean {
  if (what === 'press' || what === 'active' || (what === 'key' && (isAt(frame) || goesOn(frame)))) {
    busyAt = performance.now()
    answered(frame)
    typed.delete(frame)
    pressNoted(frame)
    return true
  }
  const doc = frame.ownerDocument
  if (what === 'idle' || what === 'away') {
    answered(frame)
    if (what === 'idle') giveBack(frame)
    // The browser names a page that does not have them, and none said that it does: one without the app's script took them.
    else if (doc.activeElement === frame && doc.hasFocus()) restore(frame)
    return false
  }
  if (what === 'focus') gotKeys(frame)
  if (what === 'blur' || what === 'tabbed') {
    lostKeys(frame)
    typed.delete(frame)
    if (what === 'tabbed' && isAt(frame)) tabAt = performance.now()
  }
  look(doc)
  return false
}

function goesOn(frame: HTMLIFrameElement): boolean {
  const since = typed.get(frame) ?? performance.now()
  typed.set(frame, since)
  return performance.now() - since > WHILE
}

// giveBack takes the keys from a page that took them by itself, and gives them to what had them.
function giveBack(frame: HTMLIFrameElement) {
  const doc = frame.ownerDocument
  if (doc.activeElement !== frame || isAt(frame) || ledByTab(frame)) return
  const now = performance.now()
  // Nobody goes to a page that is out of sight, or in a window behind others.
  if (inSight(frame) && doc.hasFocus() && now - busyAt > WHILE && now - handAt > HANDS) return
  restore(frame)
  again(frame)
}

// restore gives the keys that the browser says a frame has to what had them.
function restore(frame: HTMLIFrameElement) {
  const doc = frame.ownerDocument
  outOf(frame)
  const at = frameAt(doc)
  const before = had.get(doc)
  if (at && inSight(at)) backInto(at)
  else if (before?.isConnected) focusAgain(before)
}

// again counts that a page took the keys, and ends one that goes on doing so.
function again(frame: HTMLIFrameElement) {
  const now = performance.now()
  const last = took.get(frame)
  const times = last && now - last.at < WHILE ? last.times + 1 : 1
  took.set(frame, { times, at: now })
  if (times >= TOO_OFTEN) ends.get(frame)?.()
}

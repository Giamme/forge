// What one types while a terminal starts is for that terminal. A shell shows a tenth of a second after its key, later on
// a busy computer, and until then the keys would go to the terminal one came from. They wait here, and are typed into
// the new one as soon as it shows, as every terminal program does it.
import type { TerminalInfo } from '@/lib/terminals'
import { keyAction } from '@/panels/terminal-parts'
import { platform } from './keys'
import { startTerminal, type TerminalLaunch } from './tiles'

// LONGEST is how long keys are held back, in milliseconds, for a terminal that does not come. What was typed goes with
// it: nothing runs by itself in one that is opened later.
const LONGEST = 5_000

// Take types into a terminal: what came by its keys, or was pasted.
type Take = (text: string, pasted: boolean) => void

const shown = new Map<string, { element: Element; take: Take }>()
const waiting = new Map<string, [text: string, pasted: boolean][]>() // for terminals that do not show yet
let end = () => {} // ends the wait that is on

// startToType starts a terminal that the person goes to: what they type until it has the keys is typed into it.
export async function startToType(launch: TerminalLaunch, size?: { cols?: number; rows?: number }): Promise<TerminalInfo> {
  const wait = holdKeys()
  try {
    const info = await startTerminal(launch, size)
    wait.isFor(info.id)
    return info
  } catch (error) {
    wait.drop()
    throw error
  }
}

// takesTyped is told of a terminal that shows, in element, and types into it what waited for it.
export function takesTyped(terminal: string, element: Element, take: Take): () => void {
  const view = { element, take }
  shown.set(terminal, view)
  handOver(terminal)
  return () => {
    if (shown.get(terminal) === view) shown.delete(terminal)
  }
}

function handOver(terminal: string) {
  const view = shown.get(terminal)
  if (view) waiting.get(terminal)?.splice(0).forEach(([text, pasted]) => view.take(text, pasted))
}

// holdKeys holds the keys back until the new terminal has them, or the person goes on to something else: with the
// pointer, or by a key that types nothing.
function holdKeys() {
  end()
  const typed: [string, boolean][] = []
  let terminal = ''
  let released = false // the key that started the terminal, which may still be held down

  const taken = ({ target }: Event) =>
    target instanceof Element && (!!target.closest('[data-open][role$="dialog"]') || !!shown.get(terminal)?.element.contains(target))
  const hold = (event: Event) => {
    event.preventDefault()
    event.stopPropagation()
  }
  const type = (text: string, pasted = false) => {
    typed.push([text, pasted])
    handOver(terminal)
  }

  const onKey = (event: KeyboardEvent) => {
    if (taken(event)) return stop()
    released ||= !event.repeat
    if (!released) return hold(event)
    const text = textOf(event)
    if (text === null) return stop()
    if (text === undefined) return
    hold(event)
    type(text)
  }
  const onPaste = (event: ClipboardEvent) => {
    if (taken(event)) return stop()
    const text = event.clipboardData?.getData('text/plain')
    if (!text) return
    hold(event)
    type(text, true)
  }
  let holds = true
  const stop = () => {
    if (!holds) return
    holds = false
    window.removeEventListener('keydown', onKey, true)
    window.removeEventListener('paste', onPaste, true)
    window.removeEventListener('pointerdown', stop, true)
    if (end === stop) end = () => {}
  }

  // The page of an extension would have them all to itself.
  const page = document.activeElement instanceof HTMLIFrameElement ? document.activeElement : null
  page?.blur()
  window.addEventListener('keydown', onKey, true)
  window.addEventListener('paste', onPaste, true)
  window.addEventListener('pointerdown', stop, true)
  end = stop
  setTimeout(() => {
    stop()
    typed.length = 0
    waiting.delete(terminal)
  }, LONGEST)

  return {
    isFor(id: string) {
      terminal = id
      waiting.set(id, typed)
      handOver(id)
    },
    drop() {
      stop()
      if (page && document.activeElement === document.body) page.focus()
    },
  }
}

const KEYS: Record<string, string> = {
  Enter: '\r',
  Tab: '\t',
  Backspace: '\x7f',
  Escape: '\x1b',
  ArrowUp: '\x1b[A',
  ArrowDown: '\x1b[B',
  ArrowRight: '\x1b[C',
  ArrowLeft: '\x1b[D',
}

const NOT_YET = ['Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'CapsLock', 'Dead', 'Process']

// textOf is what a key sends to a terminal: null when it sends nothing there, undefined when what it writes comes after
// it, if anything does: a key held with others, the paste key, an input method.
export function textOf(event: KeyboardEvent): string | null | undefined {
  const { key, ctrlKey, altKey, shiftKey, metaKey } = event
  if (event.isComposing || NOT_YET.includes(key)) return undefined
  const sign = [...key].length === 1
  if (sign && ((!ctrlKey && !altKey && !metaKey) || event.getModifierState('AltGraph'))) return key
  const action = keyAction(event)
  if (action) return action === 'paste' ? undefined : null
  if (!ctrlKey && !altKey && !metaKey) return KEYS[key] ?? null
  if (altKey && !ctrlKey && !metaKey) return sign && platform() === 'mac' ? key : null // Option writes signs on a Mac
  return ctrlKey && !altKey && !shiftKey && !metaKey && /^[a-z]$/.test(key) ? String.fromCharCode(key.charCodeAt(0) - 96) : null
}

// copyText puts text on the clipboard, whatever the window: the browser's clipboard, then the old
// copy command, then the app itself (POST /app/clipboard, the system's own tool). The desktop window's
// webview (WKWebView on macOS, WebKitGTK, WebView2) can refuse the page's clipboard, so there the app
// goes first. It resolves when the text is on the clipboard, and rejects when nothing could put it there.
import { api } from './api'
import { inDesktop } from './desktop'
import { returnFocus } from './frame-focus'

async function browserClipboard(text: string) {
  if (!navigator.clipboard?.writeText) throw new Error('no clipboard')
  await navigator.clipboard.writeText(text)
}

function copyCommand(text: string) {
  const area = document.createElement('textarea')
  area.value = text
  area.setAttribute('readonly', '')
  area.style.position = 'fixed'
  area.style.opacity = '0'
  area.style.inset = '0'
  const focused = document.activeElement
  document.body.append(area)
  area.select()
  let done: boolean
  try {
    done = document.execCommand('copy')
  } finally {
    area.remove()
    if (returnFocus(focused)) (focused as HTMLElement | null)?.focus?.()
  }
  if (!done) throw new Error('the copy command was refused')
}

async function appClipboard(text: string) {
  await api.post('/app/clipboard', { text })
}

export function copyText(text: string): Promise<void> {
  return tryEach(text, inDesktop() ? [appClipboard, browserClipboard, copyCommand] : [browserClipboard, copyCommand, appClipboard])
}

// copyFromProgram puts there what a program in a terminal copied for the user. The copy command takes the keys
// for a moment, which that program would see: it is left out.
export function copyFromProgram(text: string): Promise<void> {
  return tryEach(text, inDesktop() ? [appClipboard, browserClipboard] : [browserClipboard, appClipboard])
}

// pastedText is the text on the clipboard, for a Paste of the app's own that was just pressed in win: only the window with
// the focus may read it. Safari and Firefox show theirs once more at the pointer, and Chrome asks the first time.
export function pastedText(win: Window | null | undefined = window): Promise<string> {
  return win?.navigator.clipboard?.readText?.() ?? Promise.reject(new Error('no clipboard'))
}

async function tryEach(text: string, ways: ((text: string) => Promise<void> | void)[]): Promise<void> {
  let last: unknown = null
  for (const way of ways) {
    try {
      await way(text)
      return
    } catch (error) {
      last = error
    }
  }
  throw last instanceof Error ? last : new Error('the clipboard refused it')
}

// copyText puts text on the clipboard, whatever the window: the browser's clipboard, then the old
// copy command, then the app itself (POST /app/clipboard, the system's own tool). The desktop window's
// webview (WKWebView on macOS, WebKitGTK, WebView2) can refuse the page's clipboard, so there the app
// goes first. It resolves when the text is on the clipboard, and rejects when nothing could put it there.
import { api } from './api'
import { inDesktop } from './desktop'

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
  const focused = document.activeElement as HTMLElement | null
  document.body.append(area)
  area.select()
  let done: boolean
  try {
    done = document.execCommand('copy')
  } finally {
    area.remove()
    focused?.focus?.()
  }
  if (!done) throw new Error('the copy command was refused')
}

async function appClipboard(text: string) {
  await api.post('/app/clipboard', { text })
}

export async function copyText(text: string): Promise<void> {
  const ways = inDesktop() ? [appClipboard, browserClipboard, copyCommand] : [browserClipboard, copyCommand, appClipboard]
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

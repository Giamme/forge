// The token that the app wants with every question: /app/…, /api/… and its websockets (internal/server/enter.go). The link
// of `forge dash open` brings a word, and the page gets the token for it, once. It is kept in the page's own storage, which
// a browser keeps apart for each port. As a cookie it would go to every server on 127.0.0.1 that the browser opens.
import { again } from './again'

const KEPT = 'forge-dash-token'
const WORD = 'enter'

let here = '' // for a browser that lets the page keep nothing: it lasts until the page loads again

// tokenNow is read for each question: a newer link in another tab brings one that this page goes on with too.
function tokenNow(): string {
  try {
    here = window.localStorage.getItem(KEPT) ?? here
  } catch {
    // here has it, or none does
  }
  return /^[\w-]*$/.test(here) ? here : ''
}

function keep(token: string) {
  here = token
  try {
    window.localStorage.setItem(KEPT, token)
  } catch {
    // here has it
  }
}

// ask is fetch for the app's own routes, and the only way to them.
export function ask(path: string, init: RequestInit & { headers?: Record<string, string> } = {}): Promise<Response> {
  return fetch(path, { ...init, headers: { ...init.headers, 'X-Forge-Dash-Token': tokenNow() } })
}

// openSocket is new WebSocket for the app's own routes. No page can set a header on one: the token is the name of a
// protocol there, beside the one that the app answers with.
export function openSocket(url: string): WebSocket {
  return new WebSocket(url, ['forge-dash', `forge-dash.token.${tokenNow()}`])
}

// letIn says whether the app takes this page, before anything of it asks for more: one that comes by a link gets the token
// for its word, and the app looks at the one that any other has. A page without an answer is not refused: the app went away
// meanwhile, and the page says that (lib/app-gone.ts).
export async function letIn(): Promise<boolean> {
  const address = new URL(window.location.href)
  const word = address.searchParams.get(WORD)
  try {
    if (word !== null) {
      address.searchParams.delete(WORD)
      window.history.replaceState(window.history.state, '', address)
      const headers = { 'Content-Type': 'application/json', Accept: 'application/json' }
      const answer = await again(() => fetch('/app/enter', { method: 'POST', headers, body: JSON.stringify({ word }) }))
      if (answer.ok) {
        keep(((await answer.json()) as { token: string }).token)
        return true
      }
    }
    return (await again(() => ask('/app/health', { headers: { Accept: 'application/json' }, cache: 'no-store' }))).status !== 401
  } catch {
    return true
  }
}

// whenLetIn calls then once another page of this browser came by a newer link. It returns what ends that.
export function whenLetIn(then: () => void): () => void {
  const heard = (event: StorageEvent) => event.key === KEPT && event.newValue && then()
  window.addEventListener('storage', heard)
  return () => window.removeEventListener('storage', heard)
}

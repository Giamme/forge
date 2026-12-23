// How often an extension may ask the person something. A dialog covers all of the app, so one that comes back each
// time it was closed would hold them there. After a few noes in a row, one soon after the other, the extension's
// questions are refused for a while (busy), or until the person presses something in a page of it.
import { extensionNotice } from './extension-notices'

export const MOST_NOES = 3
export const SOON_MS = 10_000 // from one no to the next, for the two to be in a row
export const REST_MS = 60_000

interface Noes {
  n: number
  at: number
  until: number
}

const noes = new Map<string, Noes>()

// mayAsk says whether the extension with this key may ask now.
export function mayAsk(key: string): boolean {
  return performance.now() >= (noes.get(key)?.until ?? 0)
}

// answered hears what the person said to a question of the extension id, whose name is name.
export function answered(extension: { key: string; id: string; name: string }, yes: boolean) {
  const { key, id, name } = extension
  if (yes) return void noes.delete(key)
  const now = performance.now()
  const last = noes.get(key)
  const n = last && now - last.at < SOON_MS ? last.n + 1 : 1
  const rests = n >= MOST_NOES
  noes.set(key, { n: rests ? 0 : n, at: now, until: rests ? now + REST_MS : 0 })
  if (!rests) return
  extensionNotice(id, {
    title: `${name} keeps asking`,
    description: 'Its questions wait for a minute, or until you press something in its page.',
    actionProps: { children: 'Manage', onClick: () => (window.location.hash = `#/extensions/manage/${id}`) },
  })
}

// pressedAgain hears that the person pressed something in a page of the extension: what it asks now, they may want.
export function pressedAgain(key: string) {
  noes.delete(key)
}

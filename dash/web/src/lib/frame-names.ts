// The pages of each extension come from a name of its own, http://<host>.localhost:<port>/ext/…, which leads to the
// app's server as its own address does (internal/server/names.go). Chrome keeps all pages of one site in one process,
// so from one address an extension that crashes, or has a loop that never ends, takes the pages of all others with it.
// It also opens no more than six connections to an address: one that loads much would keep the others waiting.
//
// Only a browser that is known to hold sites apart is given names, and it need not lead them here: the app may be
// looked at from another computer, through a tunnel. So before the first frame this window asks for a word at a name
// made for that, the one that the server put in the list of extensions. Unless it comes, the pages keep the app's own
// address.
import { useEffect, useSyncExternalStore } from 'react'
import { useInstalledExtensions } from './extensions'
import { inChrome } from './frame-input'

const TRIAL = 'forge' // the name, and what it is asked for
const WORD = '/ext/~names'
const PATIENCE = 2000 // ms for the answer: it comes from this computer

let asked: string | undefined // the word that was looked for last
let found: { word: string; own: boolean } | undefined // whether it came
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

const under = (host: string, path: string) => `http://${host}.localhost${window.location.port && `:${window.location.port}`}${path}`

const mayHaveNames = () => inChrome() && window.location.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(window.location.hostname)

async function comes(word: string): Promise<boolean> {
  try {
    const answer = await fetch(under(TRIAL, WORD), { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(PATIENCE) })
    return answer.ok && (await answer.text()) === word
  } catch {
    return false
  }
}

async function look(word: string) {
  if (asked === word) return
  asked = word
  const own = await comes(word)
  if (asked !== word) return // the app started again meanwhile
  found = { word, own }
  for (const listener of [...listeners]) listener()
}

// useNames says whether the pages of extensions have names of their own in this window, and undefined until that is
// known.
export function useNames(): boolean | undefined {
  const names = useInstalledExtensions()?.names
  const word = names && mayHaveNames() ? names : undefined
  const now = useSyncExternalStore(subscribe, () => found)
  useEffect(() => {
    if (word) void look(word)
  }, [word])
  if (!word) return false
  return now?.word === word ? now.own : undefined
}

// usePageAddress is where a page of an extension comes from: host is the extension's name, and path the page's in the app.
export function usePageAddress(host: string | undefined, path: string): string {
  return useNames() && host ? under(host, path) : path
}

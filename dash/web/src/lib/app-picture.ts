// The pictures that the app has at addresses of its own: what a person put into a chat, what forge took of a page. A
// browser asks for an <img> without the token, so the page asks for each and shows it as data:. The last ones stay for a
// while: a picture is shown small and then whole, and one goes to and fro between two of them.
import { useCallback, useSyncExternalStore } from 'react'
import { again } from './again'
import { dataUrl } from './chat-desk'
import { ask } from './token'

export interface AppPicture {
  url: string // "" until it is there
  lost: boolean // it is not there any more, or cannot be read
}

interface Kept {
  now: AppPicture
  asked?: AbortController
  readers: Set<() => void>
}

const COMES: AppPicture = { url: '', lost: false }
const LOST: AppPicture = { url: '', lost: true }
const MOST = 24 // that nobody looks at now

const kept = new Map<string, Kept>() // the one looked at last comes last

function load(address: string, picture: Kept) {
  const asked = new AbortController()
  picture.asked = asked
  again(() => ask(address, { signal: asked.signal }))
    .then(async (answer): Promise<AppPicture> => (answer.ok ? { url: await dataUrl(await answer.blob()), lost: false } : LOST))
    .catch(() => LOST)
    .then((now) => {
      if (asked.signal.aborted) return
      picture.asked = undefined
      picture.now = now
      for (const reader of [...picture.readers]) reader()
    })
}

function look(address: string, changed: () => void): () => void {
  const picture = kept.get(address) ?? { now: COMES, readers: new Set() }
  kept.delete(address)
  kept.set(address, picture)
  picture.readers.add(changed)
  if (!picture.now.url && !picture.asked) load(address, picture)
  return () => {
    picture.readers.delete(changed)
    if (picture.readers.size) return
    picture.asked?.abort()
    picture.asked = undefined
    if (!picture.now.url && kept.get(address) === picture) kept.delete(address)
    const idle = [...kept].filter(([, { readers }]) => !readers.size)
    for (const [old] of idle.slice(0, Math.max(0, idle.length - MOST))) kept.delete(old)
  }
}

const own = (address: string) => address.startsWith('/app/') || address.startsWith('/api/')
const nothing = () => {}

// usePicture is the picture at one of the app's own addresses, as the page can show it. Any other address stays as it is,
// such as the picture itself (data:).
export function usePicture(address: string): AppPicture {
  const mine = own(address)
  const subscribe = useCallback((changed: () => void) => (mine ? look(address, changed) : nothing), [address, mine])
  const come = useSyncExternalStore(subscribe, () => (mine ? (kept.get(address)?.now ?? COMES) : null))
  return come ?? { url: address, lost: false }
}

// useAppPicture is its address alone, "" until it is there.
export const useAppPicture = (address: string): string => usePicture(address).url

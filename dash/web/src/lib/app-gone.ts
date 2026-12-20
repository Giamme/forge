// Whether the app behind the page is gone, and why (workbench/AppGone.tsx shows it): the socket away for
// a few seconds, then the health route asked: no answer is a stopped app, a refused sign-in one that
// started again with a new token.
import { useEffect, useState } from 'react'
import type { SocketState } from './socket'

export type Gone = 'stopped' | 'restarted'

// How long the socket may be away before the page asks why, and how often it asks again.
export const GRACE_MS = 4000
export const ASK_EVERY_MS = 3000

// whyGone asks the app's health route: no answer is a stopped app, a refused sign-in a restarted one.
export async function whyGone(fetcher: typeof fetch = fetch): Promise<Gone | null> {
  try {
    const answer = await fetcher('/app/health', { headers: { Accept: 'application/json' }, cache: 'no-store' })
    if (answer.status === 401 || answer.status === 403) return 'restarted'
    return null
  } catch {
    return 'stopped'
  }
}

// useAppGone says whether the app is gone, once the socket has been away for GRACE_MS.
export function useAppGone(connection: SocketState, fetcher: typeof fetch = fetch): Gone | null {
  const [gone, setGone] = useState<Gone | null>(null)
  const [seen, setSeen] = useState(false)
  if (connection === 'open' && !seen) setSeen(true)
  useEffect(() => {
    if (connection === 'open' || !seen) return // a page still starting says so in its status bar
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    const forget = setTimeout(() => !stopped && setGone(null)) // what an earlier drop found
    const ask = async () => {
      const why = await whyGone(fetcher)
      if (stopped) return
      setGone(why)
      timer = setTimeout(ask, ASK_EVERY_MS)
    }
    timer = setTimeout(ask, GRACE_MS)
    return () => {
      stopped = true
      clearTimeout(forget)
      clearTimeout(timer)
    }
  }, [connection, seen, fetcher])
  return connection === 'open' ? null : gone
}


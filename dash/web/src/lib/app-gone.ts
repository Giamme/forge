// Whether the app behind the page is gone, and why (workbench/AppGone.tsx shows it): the socket away for
// a few seconds, then the health route asked: no answer is a stopped app, a refused sign-in one that
// started again with a new token.
import { useEffect, useState } from 'react'
import type { SocketState } from './socket'

export type Gone = 'stopped' | 'restarted'

// How long the socket may be away before the page asks why, and how often it asks again.
export const GRACE_MS = 4000
export const ASK_EVERY_MS = 3000

// whyGone asks the app's health route: no answer is a stopped app, a refused sign-in a restarted one. The app answers with
// JSON, whatever is wrong with it. Anything else comes from another program, which got the port after the app had stopped.
export async function whyGone(fetcher: typeof fetch = fetch): Promise<Gone | null> {
  try {
    const answer = await fetcher('/app/health', { headers: { Accept: 'application/json' }, cache: 'no-store' })
    if (answer.status === 401 || answer.status === 403) return 'restarted'
    return answer.headers.get('Content-Type')?.includes('json') ? null : 'stopped'
  } catch {
    return 'stopped'
  }
}

// useAppGone says whether the app is gone, once the socket has been away for GRACE_MS.
export function useAppGone(connection: SocketState, fetcher: typeof fetch = fetch): Gone | null {
  const [gone, setGone] = useState<Gone | null>(null)
  const [seen, setSeen] = useState(false)
  const here = connection === 'open'
  if (here && !seen) setSeen(true)
  if (here && gone) setGone(null)
  // A socket that is away tries again and again, 'connecting' and 'closed' by turns: both are away, so that no try
  // starts the wait anew or takes the notice off the page for a while.
  const away = seen && !here // a page still starting says so in its status bar
  useEffect(() => {
    if (!away) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    const ask = async () => {
      const why = await whyGone(fetcher)
      if (stopped) return
      setGone(why)
      timer = setTimeout(ask, ASK_EVERY_MS)
    }
    timer = setTimeout(ask, GRACE_MS)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [away, fetcher])
  return here ? null : gone
}

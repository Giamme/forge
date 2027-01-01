// useLookedAt tells the app that the person has something in front of them, for as long as they do: the bell then says
// nothing of it. What they look at is a topic this page is subscribed to meanwhile, and on which nothing ever comes
// (internal/server/hub.go Subscribed). null: they have not, as behind another tab.
import { useEffect } from 'react'
import { useSocket } from './live'
import { inFront } from './system-notes'

export function useLookedAt(topic: string | null) {
  const socket = useSocket()
  useEffect(() => {
    if (topic === null) return
    let leave: (() => void) | null = null
    const tell = () => {
      if (inFront()) leave ??= socket.subscribe(topic, () => {})
      else {
        leave?.()
        leave = null
      }
    }
    tell()
    window.addEventListener('focus', tell)
    window.addEventListener('blur', tell)
    document.addEventListener('visibilitychange', tell)
    return () => {
      window.removeEventListener('focus', tell)
      window.removeEventListener('blur', tell)
      document.removeEventListener('visibilitychange', tell)
      leave?.()
    }
  }, [socket, topic])
}

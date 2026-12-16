// The page's live connection: one Socket for the whole page, and hooks that read its topics.
import { createContext, useCallback, useContext, useEffect, useSyncExternalStore, type ReactNode } from 'react'
import type { AppStatus } from './api'
import { Socket, type SocketState } from './socket'

const SocketContext = createContext<Socket | null>(null)

export function LiveProvider({ socket, children }: { socket: Socket; children: ReactNode }) {
  useEffect(() => {
    socket.start()
    return () => socket.stop()
  }, [socket])
  return <SocketContext.Provider value={socket}>{children}</SocketContext.Provider>
}

export function useSocket(): Socket {
  const socket = useContext(SocketContext)
  if (!socket) throw new Error('useSocket outside a LiveProvider')
  return socket
}

export function useSocketState(): SocketState {
  const socket = useSocket()
  const subscribe = useCallback((changed: () => void) => socket.onChange(changed), [socket])
  return useSyncExternalStore(subscribe, () => socket.state)
}

// useTopic is the last event on topic, and follows new ones; undefined until the first arrives.
export function useTopic<T>(topic: string): T | undefined {
  const socket = useSocket()
  // A stable subscribe: React subscribes again whenever it changes.
  const subscribe = useCallback((changed: () => void) => socket.subscribe(topic, changed), [socket, topic])
  return useSyncExternalStore(subscribe, () => socket.lastEvent(topic) as T | undefined)
}

// useAppStatus is the app, forge and the data server, as the "status" topic tells them.
export function useAppStatus(): AppStatus | undefined {
  return useTopic<AppStatus>('status')
}

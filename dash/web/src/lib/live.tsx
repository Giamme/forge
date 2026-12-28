// The page's live connection: one Socket for the whole page, the store of forge's data on top of it
// (lib/forgedata.ts), and the hooks panels read them with.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { AppStatus } from './api'
import { RunDetail, RunList } from './forge'
import { ForgeData, NOTHING, type Live, type Mismatch } from './forgedata'
import type { Shape } from './shape'
import { Socket, type SocketState } from './socket'
import { talkOver } from './windows'

const SocketContext = createContext<Socket | null>(null)
const DataContext = createContext<ForgeData | null>(null)

export function LiveProvider({ socket, data, children }: { socket: Socket; data?: ForgeData; children: ReactNode }) {
  const store = useMemo(() => data ?? new ForgeData(socket), [socket, data])
  useEffect(() => {
    socket.start()
    const quiet = talkOver(socket)
    return () => {
      quiet()
      socket.stop()
    }
  }, [socket])
  // The app reads forge's data less often while every page's tab is hidden.
  useEffect(() => {
    const tell = () => socket.setHidden(document.visibilityState === 'hidden')
    tell()
    document.addEventListener('visibilitychange', tell)
    return () => document.removeEventListener('visibilitychange', tell)
  }, [socket])
  return (
    <SocketContext.Provider value={socket}>
      <DataContext.Provider value={store}>{children}</DataContext.Provider>
    </SocketContext.Provider>
  )
}

export function useSocket(): Socket {
  const socket = useContext(SocketContext)
  if (!socket) throw new Error('useSocket outside a LiveProvider')
  return socket
}

export function useForgeData(): ForgeData {
  const data = useContext(DataContext)
  if (!data) throw new Error('useForgeData outside a LiveProvider')
  return data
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

// useHostOS is the system of the computer that the app runs on, in its status's word for it ('windows'). It is '' where nobody
// knows: on a page without a link, and with an app from before.
export function useHostOS(): string {
  const socket = useContext(SocketContext)
  const subscribe = useCallback((changed: () => void) => socket?.subscribe('status', changed) ?? (() => {}), [socket])
  return useSyncExternalStore(subscribe, () => (socket?.lastEvent('status') as AppStatus | undefined)?.os ?? '')
}

// useStream is a live topic's answer (lib/forgedata.ts); with no topic, nothing.
export function useStream<T>(topic: string | null, shape: Shape<T>): Live<T> {
  const data = useForgeData()
  const subscribe = useCallback(
    (changed: () => void) => (topic ? data.watch(topic, shape as Shape<unknown>, changed) : () => {}),
    [data, topic, shape],
  )
  return useSyncExternalStore(subscribe, () => (topic ? data.stream(topic) : NOTHING) as Live<T>)
}

// The run keys the app follows (internal/live): forge's registry keys.
export const RUN_KEY = /^[A-Za-z0-9_-]{1,64}$/
const NOT_A_RUN: Live<never> = Object.freeze({ loading: false, error: 'not found' })

// useRuns is forge's run list, live.
export function useRuns(): Live<RunList> {
  return useStream('runs', RunList)
}

// useRun is one run, live; with no key, nothing.
export function useRun(key: string | null | undefined): Live<RunDetail> {
  const topic = key && RUN_KEY.test(key) ? `run:${key}` : null
  const live = useStream(topic, RunDetail)
  return key && !topic ? NOT_A_RUN : live
}

// How long a change waits at most until forge was read again, in ms.
const SHOWN_LIMIT = 1000

// useShown is whether what the page has of a run was read at since (epoch ms) or later, so that a change made by then
// shows. True too for a run that nothing on the page follows, and once forge takes too long to wait for.
export function useShown(run: string | undefined, since: number | undefined): boolean {
  const data = useForgeData()
  const at = run ? data.updatedAt(`run:${run}`) : undefined
  const [, look] = useState(0)
  const [late, setLate] = useState<number>()
  const waits = since !== undefined && at !== undefined && at < since && late !== since
  useEffect(() => {
    if (!waits) return
    const again = setInterval(() => look((n) => n + 1), 30) // an answer that is the one before changes nothing but its time
    const limit = setTimeout(() => setLate(since), SHOWN_LIMIT)
    return () => {
      clearInterval(again)
      clearTimeout(limit)
    }
  }, [waits, since])
  return !waits
}

// useRunsRead is whether forge has answered for each of these runs, well or not. It follows them, so what draws one next
// has it at once.
export function useRunsRead(keys: readonly string[]): boolean {
  const data = useForgeData()
  const topics = keys
    .filter((key) => RUN_KEY.test(key))
    .map((key) => `run:${key}`)
    .join(' ')
  const subscribe = useCallback(
    (changed: () => void) => {
      const stops = topics ? topics.split(' ').map((topic) => data.watch(topic, RunDetail as Shape<unknown>, changed)) : []
      return () => stops.forEach((stop) => stop())
    },
    [data, topics],
  )
  return useSyncExternalStore(subscribe, () => !topics || topics.split(' ').every((topic) => !data.stream(topic).loading))
}

// HOLD is how long the run before stays on screen while the next one is read, in ms.
export const HOLD = 400

// useSteady is value, which is about run, as a panel should draw it: when it turns to another run, what it was
// stays until forge answered for that one. A run is read in a few hundredths of a second, and without this every
// panel of the page would empty itself for that moment. An answer that takes longer than HOLD is not waited for:
// the panel says that it reads the run.
export function useSteady<T>(value: T, run: string | null): T {
  const { loading } = useRun(run)
  const [shown, setShown] = useState({ value, run })
  const [late, setLate] = useState<string | null>(null)
  const waits = loading && run !== null && shown.run !== null && run !== shown.run && run !== late
  useEffect(() => {
    if (!waits) return
    const timer = setTimeout(() => setLate(run), HOLD)
    return () => clearTimeout(timer)
  }, [waits, run])
  if (waits) return shown.value
  if (shown.value !== value || shown.run !== run) setShown({ value, run })
  return value
}

// useRead is an answer a panel reads on demand, from the page's cache: read again whenever version
// changes (see ForgeData.read). The second value reads it again now, and answers with what came.
export function useRead<T>(path: string | null, shape: Shape<T>, version?: unknown): [Live<T>, () => Promise<Live<T>>] {
  const data = useForgeData()
  const subscribe = useCallback((changed: () => void) => (path ? data.watchRead(path, changed) : () => {}), [data, path])
  const live = useSyncExternalStore(subscribe, () => (path ? data.readState(path) : NOTHING) as Live<T>)
  useEffect(() => {
    if (path) data.read(path, shape as Shape<unknown>, version)
  }, [data, path, shape, version])
  const again = useCallback(async () => {
    if (path) await data.read(path, shape as Shape<unknown>, version, true)
    return (path ? data.readState(path) : NOTHING) as Live<T>
  }, [data, path, shape, version])
  return [live, again]
}

// useReads is several answers of one kind at once, each read as useRead reads one: again whenever the version beside its
// path changes. It is the same list for as long as each of them is the same.
export function useReads<T>(asks: readonly { path: string; version?: unknown }[], shape: Shape<T>): readonly Live<T>[] {
  const data = useForgeData()
  const paths = asks.map(({ path }) => path).join('\n')
  const { watch, now } = useMemo(() => readsOf<T>(data, paths ? paths.split('\n') : []), [data, paths])
  useEffect(() => {
    for (const { path, version } of asks) void data.read(path, shape as Shape<unknown>, version)
  }) // read asks forge for what it does not have yet, and else nothing
  return useSyncExternalStore(watch, now)
}

function readsOf<T>(data: ForgeData, paths: readonly string[]) {
  let last: readonly Live<T>[] = []
  return {
    watch: (changed: () => void) => {
      const stops = paths.map((path) => data.watchRead(path, changed))
      return () => stops.forEach((stop) => stop())
    },
    now: () => {
      const live = paths.map((path) => data.readState(path) as Live<T>)
      if (live.length !== last.length || live.some((one, i) => one !== last[i])) last = live
      return last
    },
  }
}

// useFollow is an answer that keeps changing, such as a log being written: while every is set it is read
// again every ms after the last answer came (never two requests at once, however slow forge is, and one for all
// that follow it); otherwise it is read once for version, as useRead reads.
export function useFollow<T>(path: string | null, shape: Shape<T>, every: number | null, version?: unknown): Live<T> {
  const data = useForgeData()
  const subscribe = useCallback((changed: () => void) => (path ? data.watchRead(path, changed) : () => {}), [data, path])
  const live = useSyncExternalStore(subscribe, () => (path ? data.readState(path) : NOTHING) as Live<T>)
  useEffect(() => {
    if (!path) return
    if (every === null) {
      void data.read(path, shape as Shape<unknown>, version)
      return
    }
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const next = () => {
      if (!stopped) timer = setTimeout(step, every)
    }
    const step = () => void data.keepUp(path, shape as Shape<unknown>, version, every).then(next, next)
    step()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [data, path, shape, every, version])
  return live
}

// useMismatches lists forge's answers that do not have the shape the app expects.
export function useMismatches(): readonly Mismatch[] {
  const data = useForgeData()
  const subscribe = useCallback((changed: () => void) => data.watchMismatches(changed), [data])
  return useSyncExternalStore(subscribe, () => data.mismatches())
}

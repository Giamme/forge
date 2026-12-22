// The user's settings: kept by the app on disk (/app/prefs), so they outlive a restart and follow the
// user between browsers. Every window applies a change at once and saves it; the app sends it to the
// other windows on the "prefs" topic.
import { createContext, useCallback, useContext, useEffect, useSyncExternalStore, type ReactNode } from 'react'
import { api } from './api'
import { useSocket } from './live'

type Values = Record<string, unknown>

export class PrefsStore {
  loaded = false // the app's settings have arrived (or could not be read: then the defaults stand)
  failed = false // they could not be read
  private values: Values = {}
  private listeners = new Set<() => void>()
  private readonly save: (key: string, value: unknown) => Promise<unknown>

  // save keeps a value in the app; undefined forgets the setting.
  constructor(
    save: (key: string, value: unknown) => Promise<unknown> = (key, value) =>
      value === undefined ? api.delete(`/app/prefs/${key}`) : api.put(`/app/prefs/${key}`, value),
  ) {
    this.save = save
  }

  get(key: string): unknown {
    return this.values[key]
  }

  // keys are the names of the settings there are.
  keys(): string[] {
    return Object.keys(this.values)
  }

  // set applies value here at once and saves it; a failed save is reported, and the value stays for
  // this window. undefined forgets the setting.
  set(key: string, value: unknown): Promise<void> {
    if (value === undefined && !(key in this.values)) return Promise.resolve()
    const next = { ...this.values, [key]: value }
    if (value === undefined) delete next[key]
    this.values = next
    this.notify()
    return this.save(key, value).then(
      () => undefined,
      (error: unknown) => console.warn(`The setting ${key} was not saved:`, error),
    )
  }

  // replace takes the settings the app holds (on load, and from the "prefs" topic).
  replace(values: Values) {
    this.values = { ...values }
    this.loaded = true
    this.notify()
  }

  // giveUp marks the settings as loaded when they could not be read, so the page goes on with defaults.
  giveUp() {
    if (this.loaded) return
    this.loaded = true
    this.failed = true
    this.notify()
  }

  // subscribe is bound, so React can keep it (useSyncExternalStore subscribes again when it changes).
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private notify() {
    for (const listener of [...this.listeners]) listener()
  }
}

const PrefsContext = createContext<PrefsStore | null>(null)

// PrefsProvider keeps store in step with the app's settings.
export function PrefsProvider({ store, children }: { store: PrefsStore; children: ReactNode }) {
  const socket = useSocket()
  useEffect(() => {
    let live = true
    api.get<Values>('/app/prefs').then(
      (values) => live && store.replace(values ?? {}),
      (error: unknown) => {
        console.warn('The settings did not load:', error)
        if (live) store.giveUp()
      },
    )
    const stop = socket.subscribe('prefs', (values) => store.replace((values as Values) ?? {}))
    return () => {
      live = false
      stop()
    }
  }, [socket, store])
  return <PrefsContext.Provider value={store}>{children}</PrefsContext.Provider>
}

export function usePrefsStore(): PrefsStore {
  const store = useContext(PrefsContext)
  if (!store) throw new Error('usePrefsStore outside a PrefsProvider')
  return store
}

// usePref is one setting, or fallback when it was never set, with a function that changes it.
export function usePref<T>(key: string, fallback: T, valid?: (value: unknown) => value is T): [T, (value: T) => void] {
  const store = usePrefsStore()
  const raw = useSyncExternalStore(store.subscribe, () => store.get(key))
  const value = raw === undefined || (valid && !valid(raw)) ? fallback : (raw as T)
  const set = useCallback((next: T) => void store.set(key, next), [store, key])
  return [value, set]
}

export interface PrefState<T> {
  value: T
  set(value: T): void
  changed: boolean // it is not as the app comes
  reset(): void // back to how the app comes
}

// usePrefState is usePref with what Settings shows of a setting: whether it was changed, and the way back.
export function usePrefState<T>(key: string, fallback: T, valid?: (value: unknown) => value is T): PrefState<T> {
  const store = usePrefsStore()
  const [value, set] = usePref(key, fallback, valid)
  const reset = useCallback(() => void store.set(key, undefined), [store, key])
  return { value, set, changed: value !== fallback, reset }
}

// usePrefsLoaded is whether the settings have arrived.
export function usePrefsLoaded(): boolean {
  const store = usePrefsStore()
  return useSyncExternalStore(store.subscribe, () => store.loaded)
}

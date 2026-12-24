// The user's settings: kept by the app on disk (/app/prefs), so they outlive a restart and follow the
// user between browsers. Every window applies a change at once and saves it; the app sends it to every
// window on the "prefs" topic, with all its other settings.
import { createContext, useCallback, useContext, useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react'
import { toast } from '@/components/ui/toast'
import { api, RequestError } from './api'
import { useSocket } from './live'
import { sentence } from './words'

type Values = Record<string, unknown>

// A change made in this window that the app has not told back yet.
interface Change {
  value: unknown // undefined when the setting is forgotten
  state: 'waiting' | 'sent' | 'saved' // waiting: for the save before it
  since?: { value: unknown } // what the app told of the setting after it had saved the change, when that is something else
}

// What the app could not save: the settings it is about, and why. They hold in this window until it hears of them again.
export interface Unsaved {
  keys: string[]
  why: string
}

// How long after its save a change waits to be told back.
const TOLD_BACK_MS = 1000

// having is values with key set to value, or without key when value is undefined.
function having(values: Values, key: string, value: unknown): Values {
  const next = { ...values, [key]: value }
  if (value === undefined) delete next[key]
  return next
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

export class PrefsStore {
  loaded = false // the app's settings have arrived (or could not be read: then the defaults stand)
  failed = false // they could not be read
  unsaved: Unsaved | null = null
  private values: Values = {}
  private readonly left = new Map<string, unknown>() // the changes that could not be saved
  private away = false // the last of them because the app did not answer: they are saved once it does
  // The app tells all its settings at each change of one, so what it tells while a change is on its way is older
  // than the change: the changes here stay until the app has told them back.
  private readonly mine = new Map<string, Change>()
  private readonly saving = new Map<string, Promise<void>>() // the settings with a save on its way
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

  // set applies value here at once and saves it; a failed save is reported (unsaved), and the value stays for
  // this window. undefined forgets the setting. It is done once the newest value of the setting is saved.
  set(key: string, value: unknown): Promise<void> {
    if (value === undefined && !(key in this.values)) return Promise.resolve()
    const change: Change = { value, state: 'waiting' }
    this.mine.set(key, change)
    this.values = having(this.values, key, value)
    this.notify()
    const saving = this.saving.get(key) ?? this.keep(key, change)
    this.saving.set(key, saving)
    return saving
  }

  // keep saves a change and then the newest one made meanwhile, one at a time: of two saves of a setting on their way
  // together, the older could come in last and stay.
  private async keep(key: string, change: Change): Promise<void> {
    change.state = 'sent'
    try {
      await this.save(key, change.value)
      change.state = 'saved'
      setTimeout(() => this.letGo(key, change), TOLD_BACK_MS)
      if (this.left.delete(key)) this.report()
    } catch (error) {
      console.warn(`The setting ${key} was not saved:`, error)
      if (this.mine.get(key) === change) {
        this.mine.delete(key)
        this.left.set(key, change.value)
        this.away = !(error instanceof RequestError)
        this.report(this.away ? 'The app does not answer. It is saved once it does.' : (error as Error).message)
      }
    }
    const newest = this.mine.get(key)
    if (newest && newest !== change) return this.keep(key, newest)
    this.saving.delete(key)
  }

  private report(why = this.unsaved?.why ?? '') {
    this.unsaved = this.left.size ? { keys: [...this.left.keys()], why } : null
    this.notify()
  }

  // again saves what could not be saved. It is done once each has been tried.
  async again(): Promise<void> {
    await Promise.all([...this.left].map(([key, value]) => this.set(key, value)))
  }

  // letGo ends a change that the app has not told back: this window was cut off from it, or missed it for another
  // window's. What the app told since counts then.
  private letGo(key: string, change: Change) {
    if (this.mine.get(key) !== change) return
    this.mine.delete(key)
    if (!change.since) return
    this.values = having(this.values, key, change.since.value)
    this.notify()
  }

  // replace takes the settings the app holds (on load, and from the "prefs" topic), but for the changes
  // made here that it does not know of yet.
  replace(values: Values) {
    let next = { ...values }
    for (const [key, change] of [...this.mine]) {
      if (change.state !== 'waiting' && same(values[key], change.value)) {
        this.mine.delete(key)
        continue
      }
      // The first settings were asked for at the start, so they may be older than a change saved since.
      if (change.state === 'saved' && this.loaded) change.since = { value: values[key] }
      next = having(next, key, change.value)
    }
    this.values = next
    this.loaded = true
    this.notify()
    if (this.away && this.left.size) {
      this.away = false
      void this.again()
    }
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
  useUnsavedNotice(store)
  return <PrefsContext.Provider value={store}>{children}</PrefsContext.Provider>
}

const UNSAVED = 'settings-unsaved'

// useUnsavedNotice says that settings were not saved, in one notice for all of them, for as long as it is so. Put away,
// it comes back only for another reason, or when trying again did not help.
function useUnsavedNotice(store: PrefsStore) {
  const unsaved = useSyncExternalStore(store.subscribe, () => store.unsaved)
  const putAway = useRef('')
  useEffect(() => {
    const tell = ({ keys, why }: Unsaved) =>
      toast.add({
        id: UNSAVED,
        timeout: 0,
        title: keys.length === 1 ? 'A setting was not saved' : `${keys.length} settings were not saved`,
        description: sentence(why),
        data: { lamp: 'red' },
        onClose: () => {
          putAway.current = why
        },
        actionProps: { children: 'Try again', onClick: () => void store.again().then(() => store.unsaved && tell(store.unsaved)) },
      })
    if (!unsaved) {
      toast.close(UNSAVED)
      putAway.current = ''
    } else if (unsaved.why !== putAway.current) tell(unsaved)
  }, [store, unsaved])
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

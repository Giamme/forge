// The app's history of addresses, on the browser's own: go pushes an entry, a selection inside a page
// replaces one, and Back and Forward (the page header's keys, Alt Left and Right, the mouse's side
// buttons, the browser's own) all come through one place, the popstate event. Nothing else acts on those
// keys, so a Back is never taken twice.
import { useSyncExternalStore } from 'react'
import { format, parse, sameAddress, type Address } from './address'

const HOME: Address = { path: ['home'], query: {} }

interface State {
  forgeIndex?: number
}

export class History {
  private address: Address
  private index = 0
  private max = 0
  private listeners = new Set<() => void>()
  private readonly win: Window
  private readonly opened: boolean

  constructor(win: Window = window) {
    this.win = win
    this.opened = !!parse(win.location.hash)
    this.address = parse(win.location.hash) ?? HOME
    const state = (win.history.state ?? {}) as State
    if (typeof state.forgeIndex === 'number') {
      this.index = state.forgeIndex
      this.max = state.forgeIndex
    } else {
      win.history.replaceState({ ...(win.history.state ?? {}), forgeIndex: 0 }, '')
    }
    win.addEventListener('popstate', this.onPop)
    win.addEventListener('hashchange', this.onHash)
  }

  dispose() {
    this.win.removeEventListener('popstate', this.onPop)
    this.win.removeEventListener('hashchange', this.onHash)
  }

  // current is the address the app shows.
  current = (): Address => this.address

  // hasHash: the page was opened at an address of its own (a link, a reload), not at the bare app.
  hasHash(): boolean {
    return this.opened
  }

  // go shows address: a new entry, or with replace, in place of the current one. Going to the address
  // already shown changes nothing.
  go(address: Address, { replace = false }: { replace?: boolean } = {}) {
    if (sameAddress(address, this.address)) {
      // Shown already: the location still names it (the bare app opened at its first address).
      if (this.win.location.hash !== format(address)) this.win.history.replaceState({ forgeIndex: this.index }, '', format(address))
      return
    }
    this.address = address
    if (replace) {
      this.win.history.replaceState({ forgeIndex: this.index }, '', format(address))
    } else {
      this.index += 1
      this.max = this.index
      this.win.history.pushState({ forgeIndex: this.index }, '', format(address))
    }
    this.notify()
  }

  back() {
    if (this.canBack()) this.win.history.back()
  }

  forward() {
    if (this.canForward()) this.win.history.forward()
  }

  canBack(): boolean {
    return this.index > 0
  }

  canForward(): boolean {
    return this.index < this.max
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private onPop = (event: PopStateEvent) => {
    const state = (event.state ?? {}) as State
    if (typeof state.forgeIndex === 'number') this.index = state.forgeIndex
    this.take()
  }

  // A hash typed in the address bar, or a link's: a new entry of the app's.
  private onHash = () => {
    const state = (this.win.history.state ?? {}) as State
    if (typeof state.forgeIndex !== 'number') {
      this.index += 1
      this.max = this.index
      this.win.history.replaceState({ forgeIndex: this.index }, '', this.win.location.hash)
    }
    this.take()
  }

  private take() {
    const address = parse(this.win.location.hash)
    if (!address || sameAddress(address, this.address)) return
    this.address = address
    this.notify()
  }

  private notify() {
    for (const listener of [...this.listeners]) listener()
  }
}

// useHistoryAddress is the address shown, read again when it changes.
export function useHistoryAddress(history: History): Address {
  return useSyncExternalStore(history.subscribe, history.current)
}

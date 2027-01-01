// The menu bar of a Mac: its keys are the page's own, an item is grey when the page cannot do it now, and one that is picked
// runs as its key does.
import { act, cleanup, render } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Gone } from '@/lib/app-gone'
import { watchDesktop, type MenuState } from '@/lib/desktop'
import { describe as written, historyKeys, KEYMAP, macKeys, match, sameCommand, words, type Command } from './keys'
import { BAR_AREAS } from './pages'
import type { WorkbenchStore } from './store'
import { menuState, useWindowMenu } from './window-menu'

interface Entry {
  title?: string
  keys?: string
  role?: string
  command?: Command
  needs?: string
  items?: Entry[]
}
const bar = JSON.parse(readFileSync(resolve(process.cwd(), '../window/menu.json'), 'utf8')) as Entry[]
const items = bar.flatMap((menu) => menu.items ?? []).filter((item) => item.title)

// asWritten is "Cmd+Shift+D" the way the page and the menu bar show it, "⇧⌘D".
const SIGNS: Record<string, string> = { Cmd: '⌘', Alt: '⌥', Shift: '⇧', plus: '+', '-': '−' }
const asWritten = (keys: string) => ['Alt', 'Shift', 'Cmd', keys.split('+').pop()!].map((part, i) => (i === 3 || keys.includes(`${part}+`) ? (SIGNS[part] ?? part) : '')).join('')

function fakeStore(more: Partial<Record<keyof WorkbenchStore, unknown>> = {}) {
  const heard = new Set<() => void>()
  const store = {
    hasSidebar: () => true,
    holdsPanels: () => true,
    regionShown: (region: string) => region === 'sidebar',
    activePanel: () => undefined,
    history: { canBack: () => true, canForward: () => false },
    search: { found: { words: '' }, subscribe: () => () => {} },
    subscribe: (listener: () => void) => (heard.add(listener), () => heard.delete(listener)),
    run: vi.fn(),
    ...more,
  }
  return Object.assign(store as unknown as WorkbenchStore & { run: ReturnType<typeof vi.fn> }, { change: () => heard.forEach((listener) => listener()) })
}

describe('the menu bar', () => {
  it('has the keys that the page has', () => {
    const { back, forward } = historyKeys(true)
    for (const { title, keys, command } of items) {
      if (!command) continue
      expect(words(command), title).toMatch(/^[A-Z]/)
      const own = [...macKeys(true), ...KEYMAP].filter(([, one]) => sameCommand(one, command)).map(([chord]) => written(chord, true))
      if (command.kind === 'back') own.push(back)
      if (command.kind === 'forward') own.push(forward)
      if (keys) expect(own, title).toContain(asWritten(keys))
      else expect(own.every((key) => !key.includes('⌘')), `${title} has ${own.join(', ')}`).toBe(true) // a key that nobody is told of
    }
  })

  it('leaves the page no key that the system or the window has for itself', () => {
    const codes: Record<string, string> = { ',': 'Comma', '-': 'Minus', plus: 'Equal' }
    for (const { title, keys, role } of items) {
      if (!keys || !role || role === 'undo' || role === 'redo') continue // those are the page's where it has something to undo
      const last = keys.split('+').pop()!
      const press = { code: codes[last] ?? `Key${last}`, key: last.toLowerCase(), metaKey: keys.includes('Cmd+'), altKey: keys.includes('Alt+'), shiftKey: keys.includes('Shift+'), ctrlKey: keys.includes('Ctrl+') }
      expect(match(new KeyboardEvent('keydown', press), true), title).toBeUndefined()
    }
  })

  it('names the areas as the page does', () => {
    const areas = items.flatMap(({ title, command }) => (command?.kind === 'area' ? [[command.index, title]] : []))
    expect(areas).toEqual(BAR_AREAS.map((area, index) => [index, area.title]))
  })

  it('needs nothing the page does not speak of', () => {
    const searched = { found: { words: 'auth' }, subscribe: () => () => {} }
    const all = menuState(fakeStore({ activePanel: () => ({ id: 'terminal:t1' }), history: { canBack: () => true, canForward: () => true }, search: searched }), { desk: true, waiting: 1, gone: null })
    for (const { title, needs } of items) if (needs) expect(all.can, title).toContain(needs)
  })
})

describe('what the page says of itself', () => {
  const of = (store: WorkbenchStore, more: { desk?: boolean; waiting?: number; gone?: Gone | null } = {}) => menuState(store, { desk: true, waiting: 0, gone: null, ...more })

  it('is what can be done now and what is shown', () => {
    expect(of(fakeStore())).toEqual({ can: ['app', 'page', 'sidebar', 'drawer', 'detail', 'back'], shown: ['sidebar'], waiting: 0 })
    expect(of(fakeStore({ holdsPanels: () => false, hasSidebar: () => false }), { waiting: 3 })).toEqual({ can: ['app', 'page', 'back', 'waiting'], shown: [], waiting: 3 })
  })

  it('is little before the desk is there, and nothing once the app is gone', () => {
    expect(of(fakeStore(), { desk: false, waiting: 2 })).toEqual({ can: ['app'], shown: [], waiting: 0 })
    expect(of(fakeStore(), { gone: 'stopped' })).toEqual({ can: [], shown: [], waiting: 0, stopped: true })
    expect(of(fakeStore(), { gone: 'restarted' })).toEqual({ can: [], shown: [], waiting: 0, stopped: false })
  })
})

describe('the page and its window', () => {
  let sent: string[] = []
  let leave: (() => void) | undefined
  const said = () => sent.filter((message) => message.startsWith('forge:menu:')).map((message) => JSON.parse(message.slice('forge:menu:'.length)) as MenuState)
  const open = (os: string) => {
    window._wails = { invoke: (message) => sent.push(message), environment: { OS: os } }
    leave = watchDesktop()
  }
  function Page({ store, desk = true, waiting = 0, gone = null }: { store: WorkbenchStore; desk?: boolean; waiting?: number; gone?: Gone | null }) {
    useWindowMenu(store, { desk, waiting, gone })
    return <button>In the page</button>
  }

  beforeEach(() => {
    sent = []
    vi.useFakeTimers()
  })
  afterEach(() => {
    cleanup()
    leave?.()
    leave = undefined
    delete window._wails
    vi.useRealTimers()
  })

  it('says each state once, when it has settled', () => {
    open('darwin')
    let shown = true
    const store = fakeStore({ regionShown: (region: string) => region === 'sidebar' && shown })
    const page = render(<Page store={store} />)
    expect(said()).toEqual([])
    vi.advanceTimersByTime(200)
    expect(said().map((state) => state.shown)).toEqual([['sidebar']])
    store.change() // something else in the page
    vi.advanceTimersByTime(200)
    expect(said()).toHaveLength(1)
    shown = false
    store.change()
    page.rerender(<Page store={store} waiting={2} />)
    vi.advanceTimersByTime(200)
    expect(said().slice(1)).toMatchObject([{ shown: [], waiting: 2 }])
    page.unmount()
    vi.advanceTimersByTime(200)
    expect(said().at(-1)).toEqual({ can: [], shown: [], waiting: 0 })
  })

  it('says how many wait on Windows too, where the taskbar shows it, and nothing on Linux', () => {
    open('windows')
    const store = fakeStore()
    const page = render(<Page store={store} waiting={1} />)
    vi.advanceTimersByTime(200)
    page.rerender(<Page store={store} waiting={0} />)
    vi.advanceTimersByTime(200)
    expect(said().map((state) => state.waiting)).toEqual([1, 0])
    page.unmount()
    leave!()

    sent = []
    open('linux')
    render(<Page store={fakeStore()} waiting={1} />)
    vi.advanceTimersByTime(500)
    expect(said()).toEqual([])
  })

  it('runs what is picked, but not behind an open question, where only the palette’s key works', () => {
    open('darwin')
    const store = fakeStore()
    const page = render(<Page store={store} />)
    act(() => window.__forgeCommand!({ kind: 'new-chat' }))
    expect(store.run).toHaveBeenLastCalledWith({ kind: 'new-chat' })
    act(() => window.__forgeCommand!({ kind: 'quit' })) // workbench/Quit.tsx has that one
    expect(store.run).toHaveBeenCalledTimes(1)

    const dialog = document.body.appendChild(document.createElement('div'))
    dialog.setAttribute('role', 'dialog')
    dialog.appendChild(document.createElement('input')).focus()
    act(() => window.__forgeCommand!({ kind: 'settings' }))
    expect(store.run).toHaveBeenCalledTimes(1)
    act(() => window.__forgeCommand!({ kind: 'palette' }))
    expect(store.run).toHaveBeenLastCalledWith({ kind: 'palette' })
    dialog.remove()

    page.rerender(<Page store={store} desk={false} />)
    act(() => window.__forgeCommand!({ kind: 'new-chat' }))
    expect(store.run).toHaveBeenCalledTimes(2)
  })
})

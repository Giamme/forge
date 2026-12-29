// The menu bar of a Mac, which the app's own window has (dash/window/menu.go). The window cannot see the page: it hears here
// what can be done now, so that the other items are grey, what of the frame is shown, for Hide or Show, and how many things
// wait for the person, which the icon in the Dock says, and on Windows the one in the taskbar. An item that is picked comes back
// here as the command of its key.
import { useEffect } from 'react'
import type { Gone } from '@/lib/app-gone'
import { hearWindow, tellMenu, type MenuState } from '@/lib/desktop'
import { heldByDialog, type Command } from './keys'
import type { WorkbenchStore } from './store'
import { isTile } from './tiles'

interface Shown {
  desk: boolean // the desk is there: not the first steps, nor the page that says forge is missing
  waiting: number
  gone: Gone | null
}

// useWindowMenu keeps the menu bar in step with the page, and runs what is picked in it.
export function useWindowMenu(store: WorkbenchStore, { desk, waiting, gone }: Shown) {
  useEffect(() => {
    const tell = () => tellMenu(() => menuState(store, { desk, waiting, gone }))
    tell()
    const stops = [store.subscribe(tell), store.search.subscribe(tell)]
    return () => stops.forEach((stop) => stop())
  }, [store, desk, waiting, gone])
  useEffect(() => () => tellMenu(() => NOTHING), [])
  useEffect(() => {
    if (!desk || gone) return
    return hearWindow((ask) => {
      if (ask.kind !== 'quit') pick(store, ask as Command)
    })
  }, [store, desk, gone])
}

const NOTHING: MenuState = { can: [], shown: [], waiting: 0 }

export function menuState(store: WorkbenchStore, { desk, waiting, gone }: Shown): MenuState {
  if (gone) return { ...NOTHING, stopped: gone === 'stopped' }
  if (!desk) return { ...NOTHING, can: ['app'] }
  const can = {
    app: true,
    page: true,
    sidebar: store.hasSidebar(),
    drawer: store.holdsPanels(),
    detail: store.holdsPanels(),
    split: isTile(store.activePanel()?.id ?? ''),
    back: store.history.canBack(),
    forward: store.history.canForward(),
    waiting: waiting > 0,
    found: !!store.search.found.words.trim(),
  }
  return {
    can: Object.entries(can).flatMap(([what, now]) => (now ? [what] : [])),
    shown: (['sidebar', 'drawer', 'detail'] as const).filter((region) => can[region] && store.regionShown(region)),
    waiting,
  }
}

// An open question keeps the page as it is, whether a key or the menu bar would change it.
function pick(store: WorkbenchStore, command: Command) {
  if (command.kind !== 'palette' && heldByDialog(document.activeElement)) return
  store.run(command)
}

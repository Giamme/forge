// Being led to one setting (from the Settings sidebar's filter, the palette or a link: lib/settings.ts): its page brings
// it into view, gives it the focus and lights it up for a moment. An element says in data-setting-name which setting it
// is, or which ones it stands for while they are not there, by their ids with a space between.
import { useEffect, useEffectEvent, type RefObject } from 'react'
import { onShowSetting, settingShown, wantedSetting } from '@/lib/settings'
import { bringIntoView } from '@/lib/stays-in-view'

// LIT is what an element with a data-setting-name wears: a tile behind it that shows while it is lit, and fades.
export const LIT =
  'relative isolate outline-none before:pointer-events-none before:absolute before:-inset-x-3 before:inset-y-px before:-z-10 before:rounded-key before:border before:border-tile-line before:bg-module-2 before:opacity-0 before:transition-opacity before:duration-700 data-lit:before:opacity-100 data-lit:before:duration-100'

// LIT_KEY is the same for a key: a ring.
export const LIT_KEY = 'data-lit:ring-2 data-lit:ring-route'

const LIT_FOR = 1600 // ms
const LOOK_EVERY = 80 // ms, while the page still reads what its settings are

export function useSettingShown(page: RefObject<HTMLElement | null>, { onMissing, onShown }: { onMissing?(): void; onShown?(row: HTMLElement): void } = {}) {
  const missing = useEffectEvent(() => onMissing?.())
  const shown = useEffectEvent((row: HTMLElement) => onShown?.(row))
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let stop: (() => void) | undefined
    const look = () => {
      clearTimeout(timer)
      const id = wantedSetting()
      if (!id) return
      const row = [...(page.current?.querySelectorAll<HTMLElement>('[data-setting-name]') ?? [])].find((element) => element.dataset.settingName?.split(' ').includes(id))
      // A page that is not the tab in front stands outside the document.
      if (!row?.isConnected) {
        missing()
        timer = setTimeout(look, LOOK_EVERY)
        return
      }
      settingShown()
      stop?.()
      stop = bringIntoView(row, page.current!, 'center', () => shown(row))
      if (row.tabIndex < 0) row.tabIndex = -1
      row.focus({ preventScroll: true })
      row.dataset.lit = ''
      setTimeout(() => delete row.dataset.lit, LIT_FOR)
    }
    look()
    const off = onShowSetting(look)
    return () => {
      clearTimeout(timer)
      stop?.()
      off()
    }
  }, [page])
}

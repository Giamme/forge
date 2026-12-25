// The tip of whatever has only a title: a row, a name that is cut short, an age, a key that is off. The extensions' pages
// show theirs by the same rules, so those stand in their kit; it is drawn here as the tip of any key is
// (components/title-tip.tsx).
import type { Tooltip } from '@base-ui/react/tooltip'
// @ts-expect-error -- plain JavaScript, served to extension pages as it is
import { fit as fits, isRead as read, watchTips as watch } from '../../../internal/extensions/kit/tips.js'

interface Tip {
  of: HTMLElement
  text: string
  keys?: string
  side?: Tooltip.Positioner.Props['side']
  box: DOMRect
}
type Watch = (win: Window, how: { show: (tip: Tip) => void; hide: () => void; own: (el: Element) => boolean }) => () => void

export interface TitleTip extends Pick<Tip, 'text' | 'keys' | 'side'> {
  id: number // another one, another tip
  shows: boolean // or is on its way out
  anchor: { getBoundingClientRect: () => DOMRect; contextElement: Element }
  home?: HTMLElement // where it is drawn: in the window that its thing is in
}

let now: TitleTip | null = null
let of: Element | null = null
const listeners = new Set<() => void>()
const set = (tip: TitleTip | null) => {
  now = tip
  for (const told of listeners) told()
}

export const titleTip = {
  now: () => now,
  subscribe(told: () => void) {
    listeners.add(told)
    return () => void listeners.delete(told)
  },
}

// isRead tells that a thing has the words of its tip on it already, each line of it in full.
export const isRead = read as (el: Element, text: string) => boolean

// fit is a ref: words in several lines are as wide as the longest of them.
export const fit = (words: HTMLElement | null) => void (words && fits(words))

// HAS_TIP is on what has a tooltip of its own (components/ui/tooltip.tsx): its title, and those around it, say nothing.
export const HAS_TIP = 'data-has-tip'

// watchTitles shows the titles in a window as tips of the app's, in place of the browser's.
export const watchTitles = (win: Window): (() => void) =>
  (watch as Watch)(win, {
    own: (el) => el.hasAttribute(HAS_TIP),
    show(tip) {
      const id = (now?.id ?? 0) + (of === tip.of && now?.shows ? 0 : 1)
      of = tip.of
      const home = win === window ? undefined : win.document.body
      set({ id, shows: true, text: tip.text, keys: tip.keys, side: tip.side, anchor: { getBoundingClientRect: () => tip.box, contextElement: tip.of }, home })
    },
    hide: () => now && set({ ...now, shows: false }),
  })

// The theme as an extension's frame gets it (hello and theme.changed): every colour token and every
// shared token (faces, sizes, shapes) as the page shows them now, by the name of its CSS variable
// without --fd-, and whether the page is dark or light. The kit sets them on the frame's :root (#363).
import { useSyncExternalStore } from 'react'
import { COLOUR_TOKENS, EMPHASIS, SHARED_TOKENS } from '@/theme/palettes'
import { zoomNow } from '@/theme/theme'
import tokens from '@/theme/tokens.json'
import { framesFollowZoom } from '@/workbench/frame-size'

export interface FrameTheme {
  mode: 'dark' | 'light'
  palette: string
  tokens: Record<string, string>
  // What the app itself draws the page smaller by, where the browser does not hand the interface size on (frame-size.ts).
  // The page cannot see that: its devicePixelRatio is the screen's own. A canvas needs it to be sharp (the kit's dots()).
  scale: number
}

// Every variable the page's theme sets: the colours, the shared tokens, the spacing steps, how long things
// move, and each emphasis choice's variables (primary-fill, tab-mark, lamp-glow ...), which the kit's elements read.
// The kit's stylesheet defines the same names (a test holds them equal).
export const FRAME_TOKENS = [
  ...new Set([
    ...COLOUR_TOKENS,
    ...SHARED_TOKENS.filter((t) => t.kind !== 'choice').map((t) => t.name),
    ...tokens.spacing.tokens.map((t) => t.name),
    ...tokens.motion.tokens.map((t) => t.name),
    ...EMPHASIS.flatMap((e) => Object.values(e.options).flatMap((o) => Object.keys(o.vars))),
  ]),
]

function mode(root: HTMLElement): 'dark' | 'light' {
  const chosen = root.getAttribute('data-theme')
  if (chosen === 'dark' || chosen === 'light') return chosen
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
}

export function frameTheme(root: HTMLElement = document.documentElement): FrameTheme {
  const style = getComputedStyle(root)
  const tokens: Record<string, string> = {}
  for (const name of FRAME_TOKENS) {
    const value = style.getPropertyValue(`--fd-${name}`).trim()
    if (value) tokens[name] = value
  }
  return { mode: mode(root), palette: root.dataset.palette ?? 'forge', tokens, scale: framesFollowZoom() ? 1 : zoomNow() }
}

// watchTheme calls changed whenever the theme may have changed: a theme or mode picked, another interface size, or the
// system gone dark or light.
export function watchTheme(changed: () => void, root: HTMLElement = document.documentElement): () => void {
  const observer = new MutationObserver(changed)
  observer.observe(root, { attributes: true, attributeFilter: ['data-theme', 'data-palette', 'data-palette-rev', 'data-motion', ...(framesFollowZoom() ? [] : ['style'])] })
  const media = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: light)') : null
  media?.addEventListener?.('change', changed)
  return () => {
    observer.disconnect()
    media?.removeEventListener?.('change', changed)
  }
}

// The theme as words, for the name of each frame: its page wears it before its first picture (internal/server/watch.js).
// It is read once for each theme, however many frames there are: it has some two hundred values.
let words = ''
let stop: (() => void) | undefined
const hearers = new Set<() => void>()
const read = () => JSON.stringify(frameTheme())

export const themeWords = () => (stop ? words : read())

export const useThemeWords = () => useSyncExternalStore(onThemeWords, themeWords)

// onThemeWords calls hearer at the next picture after they changed.
export function onThemeWords(hearer: () => void): () => void {
  hearers.add(hearer)
  if (!stop) {
    words = read()
    let pending = 0
    const unwatch = watchTheme(() => {
      cancelAnimationFrame(pending)
      pending = requestAnimationFrame(() => {
        const now = read()
        if (now === words) return
        words = now
        for (const each of [...hearers]) each()
      })
    })
    stop = () => {
      cancelAnimationFrame(pending)
      unwatch()
    }
  }
  return () => {
    hearers.delete(hearer)
    if (hearers.size) return
    stop?.()
    stop = undefined
  }
}

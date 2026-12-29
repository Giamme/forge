// Dark, light, or the system's: the choice is a setting (usePref 'theme'); the page shows it through
// <html data-theme>, which tokens.css reads. public/boot.js applies the last choice before the first
// paint from the copy kept here in localStorage. The interface size and the motion are settings too (the
// Settings screen's Appearance), kept the same way.
import { useEffect, useSyncExternalStore } from 'react'
import { tellContainers } from '@/lib/container-rules'
import { usePref } from '@/lib/prefs'

export type ThemeChoice = 'dark' | 'light' | 'system'

export const THEMES: ThemeChoice[] = ['dark', 'light', 'system']

export const STORAGE_KEY = 'forge-dash-theme'

export function isThemeChoice(value: unknown): value is ThemeChoice {
  return value === 'dark' || value === 'light' || value === 'system'
}

// The choice that was applied last. What the page shows does not say it: the theme's editor shows the mode being edited, whatever
// was chosen.
let applied: ThemeChoice | undefined

// goesWithSystem says whether the page is light or dark as the system is, or was before the theme's editor opened.
export const goesWithSystem = () => (applied ?? initialChoice()) === 'system'

export function applyTheme(choice: ThemeChoice, root: HTMLElement = document.documentElement) {
  applied = choice
  if (choice === 'system') root.removeAttribute('data-theme')
  else root.setAttribute('data-theme', choice)
  try {
    window.localStorage.setItem(STORAGE_KEY, choice)
  } catch {
    // no storage: the next load starts from the system theme until the settings arrive
  }
}

// shownMode is the mode the page shows for a choice: itself, or the system's.
export function shownMode(choice: ThemeChoice): 'dark' | 'light' {
  if (choice !== 'system') return choice
  return window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
}

// onSystemMode calls changed when the system goes dark or light. In the app's own window that is also a moment after the person
// had the page go with the system: until then the window has the page find the system as the theme was (lib/desktop.ts).
export function onSystemMode(changed: () => void): () => void {
  const media = window.matchMedia?.('(prefers-color-scheme: light)')
  media?.addEventListener?.('change', changed)
  return () => media?.removeEventListener?.('change', changed)
}

// useShownMode is shownMode for as long as something is drawn by it.
export const useShownMode = (choice: ThemeChoice) => useSyncExternalStore(onSystemMode, () => shownMode(choice))

// useTheme is the chosen theme, applied to the page, and the function that changes it.
export function useTheme(): [ThemeChoice, (choice: ThemeChoice) => void] {
  const [choice, setChoice] = usePref<ThemeChoice>('theme', initialChoice(), isThemeChoice)
  useEffect(() => applyTheme(choice), [choice])
  return [choice, setChoice]
}

function initialChoice(): ThemeChoice {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY)
    if (isThemeChoice(stored)) return stored
  } catch {
    // fall through
  }
  return 'system'
}

// The interface size scales the desk and every popup (CSS zoom, by --fd-zoom on <html>: index.css): the
// app's text sizes are fixed pixels. Not <html> itself: the positioners that place popups by their keys
// stay unzoomed, or a popup would land off its key. A terminal keeps its own text size
// (terminal.font-size), so it undoes the zoom (terminal-view.tsx). Ctrl + and Ctrl - step through the
// sizes, Ctrl 0 goes back to the default.
export const UI_SCALES = [75, 80, 85, 90, 100, 110, 125] as const
export type UIScale = (typeof UI_SCALES)[number]
export const UI_SCALE_KEY = 'app.ui-scale'
export const DEFAULT_UI_SCALE: UIScale = 90

export function zoomOf(scale: UIScale): number {
  return scale / 100
}

// stepScale is the size one step bigger (1) or smaller (-1) than scale, or the default (0).
export function stepScale(scale: UIScale, by: -1 | 0 | 1): UIScale {
  if (by === 0) return DEFAULT_UI_SCALE
  const at = UI_SCALES.indexOf(scale)
  return UI_SCALES[Math.min(UI_SCALES.length - 1, Math.max(0, at + by))]
}

// Motion: as the system says (prefers-reduced-motion), or less always.
export type Motion = 'system' | 'less'
export const MOTION_KEY = 'app.motion'

export const APPEARANCE_STORAGE_KEY = 'forge-dash-appearance'

export function isUIScale(value: unknown): value is UIScale {
  return typeof value === 'number' && (UI_SCALES as readonly number[]).includes(value)
}

export function isMotion(value: unknown): value is Motion {
  return value === 'system' || value === 'less'
}

// zoomNow is the zoom the desk has now: a move of the pointer is that much smaller, or larger, on it.
export function zoomNow(): number {
  return Number.parseFloat(document.documentElement.style.getPropertyValue('--fd-zoom')) || zoomOf(DEFAULT_UI_SCALE)
}

export function applyAppearance(scale: UIScale, motion: Motion, root: HTMLElement = document.documentElement) {
  root.style.setProperty('--fd-zoom', String(zoomOf(scale)))
  tellContainers(zoomOf(scale))
  if (motion === 'less') root.dataset.motion = 'less'
  else delete root.dataset.motion
  try {
    window.localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify({ zoom: zoomOf(scale), motion }))
  } catch {
    // no storage: the next load starts at the default size until the settings arrive
  }
}

// useAppearance applies the interface size and the motion the user chose, and changes them.
export function useAppearance() {
  const [scale, setScale] = usePref<UIScale>(UI_SCALE_KEY, DEFAULT_UI_SCALE, isUIScale)
  const [motion, setMotion] = usePref<Motion>(MOTION_KEY, 'system', isMotion)
  useEffect(() => applyAppearance(scale, motion), [scale, motion])
  return { scale, setScale, motion, setMotion }
}

// Dark, light, or the system's: the choice is a setting (usePref 'theme'); the page shows it through
// <html data-theme>, which tokens.css reads. public/boot.js applies the last choice before the first
// paint from the copy kept here in localStorage. The text size and the motion are settings too (the
// Settings screen's Appearance), kept the same way.
import { useEffect } from 'react'
import { usePref } from '@/lib/prefs'

export type ThemeChoice = 'dark' | 'light' | 'system'

export const THEMES: ThemeChoice[] = ['dark', 'light', 'system']

export const STORAGE_KEY = 'forge-dash-theme'

export function isThemeChoice(value: unknown): value is ThemeChoice {
  return value === 'dark' || value === 'light' || value === 'system'
}

export function applyTheme(choice: ThemeChoice, root: HTMLElement = document.documentElement) {
  if (choice === 'system') root.removeAttribute('data-theme')
  else root.setAttribute('data-theme', choice)
  try {
    window.localStorage.setItem(STORAGE_KEY, choice)
  } catch {
    // no storage: the next load starts from the system theme until the settings arrive
  }
}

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

// The text size scales the desk and every popup (CSS zoom, by --fd-zoom on <html>: index.css): the
// app's text sizes are fixed pixels. Not <html> itself: the positioners that place popups by their keys
// stay unzoomed, or a popup would land off its key. A terminal keeps its own text size
// (terminal.fontSize), so it undoes the zoom (terminal-view.tsx).
export type TextSize = 'small' | 'normal' | 'large'
export const TEXT_SIZES: TextSize[] = ['small', 'normal', 'large']
export const TEXT_SIZE_KEY = 'app.text-size'
export const ZOOM: Record<TextSize, number> = { small: 0.9, normal: 1, large: 1.125 }

// Motion: as the system says (prefers-reduced-motion), or less always.
export type Motion = 'system' | 'less'
export const MOTION_KEY = 'app.motion'

export const APPEARANCE_STORAGE_KEY = 'forge-dash-appearance'

export function isTextSize(value: unknown): value is TextSize {
  return value === 'small' || value === 'normal' || value === 'large'
}

export function isMotion(value: unknown): value is Motion {
  return value === 'system' || value === 'less'
}

export function applyAppearance(textSize: TextSize, motion: Motion, root: HTMLElement = document.documentElement) {
  if (textSize === 'normal') root.style.removeProperty('--fd-zoom')
  else root.style.setProperty('--fd-zoom', String(ZOOM[textSize]))
  if (motion === 'less') root.dataset.motion = 'less'
  else delete root.dataset.motion
  try {
    window.localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify({ zoom: ZOOM[textSize], motion }))
  } catch {
    // no storage: the next load starts at the normal size until the settings arrive
  }
}

// useAppearance applies the text size and the motion the user chose, and changes them.
export function useAppearance() {
  const [textSize, setTextSize] = usePref<TextSize>(TEXT_SIZE_KEY, 'normal', isTextSize)
  const [motion, setMotion] = usePref<Motion>(MOTION_KEY, 'system', isMotion)
  useEffect(() => applyAppearance(textSize, motion), [textSize, motion])
  return { textSize, setTextSize, motion, setMotion }
}

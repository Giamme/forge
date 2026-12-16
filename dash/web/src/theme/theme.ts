// Dark, light, or the system's: the choice is a setting (usePref 'theme'); the page shows it through
// <html data-theme>, which tokens.css reads. public/boot.js applies the last choice before the first
// paint from the copy kept here in localStorage.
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

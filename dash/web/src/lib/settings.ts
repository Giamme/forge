// The app's own settings (the Settings screen, board 20): every one is a key of the settings file
// (prefs.json under the config home, GET /app/status says where), read by the page and, for the ones
// marked so, by the app too. forge's own configuration is the forge configuration panel's.
//
// The Settings nav asks the app settings panel to show a section the same way showTerminal asks the
// Terminals panel: the panel takes the request once it is open.

// READ_ONLY_KEY: the app changes nothing while it is on (the app reads it at each change). The
// --read-only flag is the same, and the setting cannot undo it.
export const READ_ONLY_KEY = 'app.read-only'

// SECTIONS are the app settings panel's sections; words, the names of the settings in each, which the
// Settings sidebar's filter finds a setting by.
export const SECTIONS = [
  { id: 'appearance', title: 'Appearance', words: ['Light or dark', 'Theme', 'Interface size', 'Motion'] },
  { id: 'themes', title: 'Themes', words: ['Palette', 'Colours', 'Custom theme'] },
  { id: 'permissions', title: 'Permissions', words: ['What the app may do', 'Read-only', 'Ask first'] },
  { id: 'terminals', title: 'Terminals', words: ['Shell', 'Text size', 'Lines kept', 'Scrollback', 'Screen reader'] },
  { id: 'notifications', title: 'Notifications', words: ['Tell me when', 'System notifications'] },
  { id: 'layouts', title: 'Pages', words: ['One arrangement per project', 'Locked pages', 'Unlock'] },
  { id: 'keyboard', title: 'Keyboard', words: ['Keys', 'Shortcuts'] },
  { id: 'about', title: 'About', words: ['forge version', 'Where forge is', 'First-launch setup', 'Tour', 'What moved', 'Quit'] },
] as const

// SETTING_WORDS are the names of the settings in Settings' other tabs, by tab.
export const SETTING_WORDS: Record<string, readonly string[]> = {
  forge: ['Retro', 'Brief', 'Summaries', 'Default profile', 'Verify command', 'Setup command', 'Gates', 'Registry', 'Dataset', 'Environment'],
  harnesses: ['Harness updates', 'Look for updates', 'Install updates', 'Model of a session', 'Folder of a session'],
  storage: ['Disk', 'Compact', 'Worktrees', 'Largest runs', 'Logs', 'Models of extensions'],
}

// settingMatch is the first name of a setting that has the filter's words, or null.
export function settingMatch(filter: string, words: readonly string[]): string | null {
  const needle = filter.trim().toLowerCase()
  if (!needle) return null
  return words.find((w) => w.toLowerCase().includes(needle)) ?? null
}

export type SectionId = (typeof SECTIONS)[number]['id']

export function sectionElementId(id: SectionId): string {
  return `settings-${id}`
}

const SHOW = 'forge:show-settings'
let wanted: SectionId | null = null

// showSection asks the app settings panel to bring a section into view.
export function showSection(id: SectionId) {
  wanted = id
  window.dispatchEvent(new CustomEvent(SHOW, { detail: id }))
}

// wantedSection is the section last asked for and not shown yet.
export function wantedSection(): SectionId | null {
  return wanted
}

export function sectionShown(id: SectionId) {
  if (wanted === id) wanted = null
}

export function onShowSection(listener: (id: SectionId) => void): () => void {
  const handle = (event: Event) => listener((event as CustomEvent<SectionId>).detail)
  window.addEventListener(SHOW, handle)
  return () => window.removeEventListener(SHOW, handle)
}

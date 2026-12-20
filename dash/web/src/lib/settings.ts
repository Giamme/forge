// The app's own settings (the Settings screen, board 20): every one is a key of the settings file
// (prefs.json under the config home, GET /app/status says where), read by the page and, for the ones
// marked so, by the app too. forge's own configuration is the forge configuration panel's.
//
// The Settings nav asks the app settings panel to show a section the same way showTerminal asks the
// Terminals panel: the panel takes the request once it is open.

// READ_ONLY_KEY: the app changes nothing while it is on (the app reads it at each change). The
// --read-only flag is the same, and the setting cannot undo it.
export const READ_ONLY_KEY = 'app.read-only'

export const SECTIONS = [
  { id: 'appearance', title: 'Appearance' },
  { id: 'themes', title: 'Themes' },
  { id: 'permissions', title: 'Permissions' },
  { id: 'harness-updates', title: 'Harness updates' },
  { id: 'terminals', title: 'Terminals' },
  { id: 'notifications', title: 'Notifications' },
  { id: 'layouts', title: 'Layouts' },
  { id: 'keyboard', title: 'Keyboard' },
] as const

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

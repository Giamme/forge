// The app's own settings (the Settings screen, board 20): every one is a key of the settings file
// (prefs.json under the config home, GET /app/status says where), read by the page and, for the ones
// marked so, by the app too. forge's own configuration is the forge configuration panel's.
//
// The Settings nav asks the app settings panel to show a section the same way showTerminal asks the
// Terminals panel: the panel takes the request once it is open. A setting on any of the pages is asked for by its name,
// which its address holds: #/settings/terminals?setting=text-size.
import { useSyncExternalStore } from 'react'
import { CONFIG_SETTINGS } from './config'
import { KIND_LABELS } from './notifications'

// READ_ONLY_KEY: the app changes nothing while it is on (the app reads it at each change). The
// --read-only flag is the same, and the setting cannot undo it.
export const READ_ONLY_KEY = 'app.read-only'

// A setting as one looks for it: name is what its page calls it, also the other words one may type for it.
export interface SettingName {
  name: string
  also?: string
}

const named = (name: string, also?: string): SettingName => ({ name, also })

// FORGE_UPDATES is the line of About on Forge's own updates (panels/forge-version.tsx).
export const FORGE_UPDATES = 'Updates of Forge'

// SECTIONS are the sections of the app's own settings, with the settings in each.
export const SECTIONS = [
  { id: 'appearance', title: 'Appearance', settings: [named('Light or dark', 'theme mode night'), named('Interface size', 'zoom scale larger smaller'), named('Motion', 'animation reduced'), named('Background effects', 'flame molten metal snow season animated home wallpaper')] },
  { id: 'themes', title: 'Themes', settings: [named('Customise a theme', 'palette colours colors accent tint ground corners room font faces surprise import export ai')] },
  { id: 'permissions', title: 'Permissions', settings: [named('What the app may do', 'read-only ask first')] },
  {
    id: 'terminals',
    title: 'Terminals',
    settings: [named('Shell', 'bash zsh fish powershell'), named('Text size', 'font terminal'), named('Lines kept', 'scrollback history'), named('Read terminals to a screen reader', 'accessibility voice')],
  },
  { id: 'notifications', title: 'Notifications', settings: [...Object.values(KIND_LABELS).map((label) => named(label, 'tell me when bell')), named('Also as system notifications', 'desktop')] },
  { id: 'layouts', title: 'Pages', settings: [named('One arrangement per project', 'layout'), named('Locked pages', 'unlock')] },
  { id: 'keyboard', title: 'Keyboard', settings: [named('Every key', 'shortcuts keys')] },
  {
    id: 'about',
    title: 'About',
    settings: [
      named(FORGE_UPDATES, 'check for updates upgrade new version newer release what is new'),
      named('forge', 'version where it is'),
      named('This app', 'version folder state'),
      named('Icon', 'applications dock spotlight launchpad finder start menu programs desktop shortcut launch'),
      named('Settings file', 'prefs.json layouts.json'),
      named('The first-launch setup', 'onboarding welcome'),
      named('Take the tour', 'help'),
      named('What moved', 'old layout'),
      named('Quit the app', 'stop close'),
    ],
  },
] as const satisfies readonly { id: string; title: string; settings: readonly SettingName[] }[]

export type SectionId = (typeof SECTIONS)[number]['id']

// TAB_SETTINGS are the settings on Settings' other tabs, by tab.
export const TAB_SETTINGS: Record<string, readonly SettingName[]> = {
  forge: CONFIG_SETTINGS,
  harnesses: [named('Your sessions', 'model of a session default harness'), named('Folder', 'directory of a session'), named('Look for updates', 'check new versions'), named('Install updates', 'automatic')],
  storage: [
    named('What takes the space', 'disk size logs worktrees snapshots compact'),
    named('By project', 'disk size compact repository'),
    named('Largest runs', 'disk size'),
    named('forge’s data', 'dataset home folder'),
    named('Models of extensions', 'disk size local delete'),
  ],
}

// settingId is a setting's name as an address holds it: text-size.
export function settingId(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

// settingAddress is where a setting is: its section (or tab), and its name.
export function settingAddress(section: string, name: string): string {
  return `#/settings/${section}?setting=${settingId(name)}`
}

// UPDATES_ADDRESS is that line's, which the bell, the status bar and the menu of a Mac lead to.
export const UPDATES_ADDRESS = settingAddress('about', FORGE_UPDATES)

// settingsNamed are the settings whose name, or another word for them, has each word of the filter.
export function settingsNamed(filter: string, settings: readonly SettingName[]): SettingName[] {
  const words = filter.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return []
  return settings.filter(({ name, also = '' }) => {
    const text = `${name} ${also}`.toLowerCase()
    return words.every((word) => text.includes(word))
  })
}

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

// The section one reads: the one at the top of the app settings panel as it scrolls, which the sidebar marks. null while
// that panel does not show.
let read: SectionId | null = null
const readers = new Set<() => void>()

export function sectionRead(id: SectionId | null) {
  if (id === read) return
  read = id
  readers.forEach((tell) => tell())
}

export function useSectionRead(): SectionId | null {
  return useSyncExternalStore(
    (tell) => {
      readers.add(tell)
      return () => readers.delete(tell)
    },
    () => read,
  )
}

const SHOW_SETTING = 'forge:show-setting'
let asked: { id: string; until: number } | null = null

// showSetting asks the Settings page in front to bring a setting into view, by its id (settingId). A page that still
// reads what its settings are has five seconds to come up with it.
export function showSetting(id: string) {
  asked = { id, until: Date.now() + 5000 }
  window.dispatchEvent(new Event(SHOW_SETTING))
}

// wantedSetting is the id of the setting last asked for and not shown yet.
export function wantedSetting(): string | null {
  return asked && Date.now() < asked.until ? asked.id : null
}

export function settingShown() {
  asked = null
}

export function onShowSetting(listener: () => void): () => void {
  window.addEventListener(SHOW_SETTING, listener)
  return () => window.removeEventListener(SHOW_SETTING, listener)
}

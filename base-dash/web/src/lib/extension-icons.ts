// The icon an extension names, in its manifest or from a frame: one of the app's, else one of the kit's,
// else a drawing of its own (a file name that ends in .svg), else the extensions' mark.
import { ICON_NAMES, type IconName, type OwnIcon } from '@/components/icon-paths'
import type { Extension } from './extensions'
import { KIT_ICONS } from './kit-icons'

const OWN = new Set<string>(ICON_NAMES)

export function isOwnIcon(name: string): name is OwnIcon {
  return OWN.has(name)
}

// iconOf is the icon named, or undefined when there is none by that name. frame is the address its
// files are served under.
export function iconOf(name: string | undefined, frame?: string): IconName | undefined {
  if (!name) return undefined
  if (name.endsWith('.svg')) {
    if (!frame?.startsWith('/ext/') || !/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(name) || name.includes('..')) return undefined
    return `url:${frame}${name}` as IconName
  }
  if (isOwnIcon(name)) return name
  return Object.hasOwn(KIT_ICONS, name) ? `kit:${name}` : undefined
}

// extensionIcon is the icon of an extension as a whole: its app's, else its first panel's that has one.
export const extensionIcon = (e: Extension): IconName =>
  iconOf(e.manifest?.app?.icon, e.frame) ?? iconOf(e.manifest?.panels?.find((p) => p.icon)?.icon, e.frame) ?? 'blocks'

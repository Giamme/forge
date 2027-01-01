// Forge among the programs of this computer, where it opens by its icon with no terminal (GET /app/icon, and `forge dash icon`:
// dash/internal/launcher/icon.go): Forge.app in Applications on a Mac, a shortcut in the Start menu on Windows, an entry that a
// Linux desktop lists.
import { useAsk } from './ask'
import { useFresh } from './fresh'
import { obj, optional, str } from './shape'
import { typed } from './typed'

// none is why this computer can have no icon.
const Answer = obj('icon', { at: str, os: str, none: optional(str) })

// Where people look for a program, by system, and what they have once Forge is there.
const PLACES: Record<string, { in: string; out: string; then: string }> = {
  darwin: { in: 'in Applications', out: 'out of Applications', then: 'The Finder, Spotlight and the Dock have it then, and it opens with no terminal.' },
  windows: { in: 'in the Start menu', out: 'out of the Start menu', then: 'It opens from there with no terminal, and can be pinned to the taskbar.' },
  linux: { in: 'among your programs', out: 'from your programs', then: 'Your desktop lists it then, and it opens with no terminal.' },
}

export interface IconPlace {
  there: boolean
  place: string // in Applications
  path?: string // of the program itself, which only a Mac shows
}

// useIconPlace is where Forge's icon is, once that is known. There is no place where there can be none: without the app's own
// window, or a desktop.
export function useIconPlace(): { icon?: IconPlace; known: boolean; os?: string; again: () => void } {
  const [{ value, error }, again] = useFresh('/app/icon', Answer)
  if (!value || value.none) return { known: !!value || !!error, again }
  const there = value.at !== ''
  return {
    icon: { there, place: (PLACES[value.os] ?? PLACES.linux).in, path: there && value.os === 'darwin' ? value.at : undefined },
    known: true,
    os: value.os,
    again,
  }
}

export interface AppIcon extends IconPlace {
  ask: () => void // put it there, or take it out, once the person said so
}

// useAppIcon is that place, with the question of its key.
export function useAppIcon(): AppIcon | undefined {
  const { icon, os = '', again } = useIconPlace()
  const ask = useAsk()
  if (!icon) return undefined
  const { there } = icon
  const place = PLACES[os] ?? PLACES.linux
  return {
    ...icon,
    ask: () =>
      ask({
        ...(there
          ? { title: `Take Forge ${place.out}?`, text: `${typed('forge dash open', os)} still opens it.`, action: 'Take it out', request: { kind: 'app.icon', remove: true } }
          : { title: `Put Forge ${place.in}?`, text: place.then, action: 'Put it there', request: { kind: 'app.icon' } }),
        closeOnDone: true,
        onDone: again,
      }),
  }
}

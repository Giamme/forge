// Forge among the programs of this computer, where it opens by its icon with no terminal (GET /app/icon, and `forge dash icon`:
// dash/internal/launcher/icon.go): Forge.app in Applications on a Mac, a shortcut in the Start menu on Windows, an entry that a
// Linux desktop lists.
import { useAsk } from './ask'
import { useFresh } from './fresh'
import { obj, optional, str } from './shape'

// none is why this computer can have no icon.
const Answer = obj('icon', { at: str, os: str, none: optional(str) })

// Where people look for a program, by system, and what they have once Forge is there.
const PLACES: Record<string, { in: string; out: string; then: string }> = {
  darwin: { in: 'in Applications', out: 'out of Applications', then: 'The Finder, Spotlight and the Dock have it then, and it opens with no terminal.' },
  windows: { in: 'in the Start menu', out: 'out of the Start menu', then: 'It opens from there with no terminal, and can be pinned to the taskbar.' },
  linux: { in: 'among your programs', out: 'from your programs', then: 'Your desktop lists it then, and it opens with no terminal.' },
}

export interface AppIcon {
  there: boolean
  place: string // in Applications
  path?: string // of the program itself, which only a Mac shows
  ask: () => void // put it there, or take it out, once the person said so
}

// useAppIcon is where Forge's icon is. It is undefined where there can be none: without the app's own window, or a desktop.
export function useAppIcon(): AppIcon | undefined {
  const [{ value: icon }, again] = useFresh('/app/icon', Answer)
  const ask = useAsk()
  if (!icon || icon.none) return undefined
  const place = PLACES[icon.os] ?? PLACES.linux
  const there = icon.at !== ''
  return {
    there,
    place: place.in,
    path: there && icon.os === 'darwin' ? icon.at : undefined,
    ask: () =>
      ask({
        ...(there
          ? { title: `Take Forge ${place.out}?`, text: 'forge dash open still opens it.', action: 'Take it out', request: { kind: 'app.icon', remove: true } }
          : { title: `Put Forge ${place.in}?`, text: place.then, action: 'Put it there', request: { kind: 'app.icon' } }),
        closeOnDone: true,
        onDone: again,
      }),
  }
}

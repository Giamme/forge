// The extensions whose page opens a kind of file (app.opens in the manifest). The app offers them where it shows
// such a file, and another extension can too (ui.openers and ui.open with a file).
import type { IconName } from '@/components/icons'
import { appOf, type Extension } from './extensions'

export interface Opener {
  extension: string // its id
  key: string
  title: string
  icon: IconName
  panel: string // the page it opens on, as the workbench names it
  page: string // the same, as its manifest does
}

export const kindOfFile = (file: string): string => /\.([^./\\]+)$/.exec(file)?.[1].toLowerCase() ?? ''

// openersOf are the extensions that open a file: those that are on and whose page is not hidden. but leaves one
// out, by its id.
export function openersOf(list: readonly Extension[], file: string, but?: string): Opener[] {
  const kind = kindOfFile(file)
  if (!kind) return []
  const openers = new Map<string, Opener>()
  for (const e of list) {
    const said = e.manifest?.app
    if (e.id === but || openers.has(e.id) || !said?.opens?.includes(kind)) continue
    const app = appOf(e)
    if (app) openers.set(e.id, { extension: e.id, key: e.key, title: app.title, icon: app.icon, panel: app.open, page: said.open })
  }
  return [...openers.values()]
}

// What a panel brings to the search within the page. One with a search of its own, as a terminal, opens that: from the menu
// bar, since such a panel has the key for itself. And an extension's page is asked, for only its own kit can read it.

// FindAsked is what an extension's page is asked (page.find in lib/bridge-api.ts).
export interface FindAsked {
  open?: true // whether it has a search of its own for the key; it is open then
  words?: string
  to?: string
  over?: true
}

export type AskFind = (what: FindAsked) => Promise<unknown>

const searches = new Map<string, () => void>()
const pages = new Map<string, AskFind>()

function keep<T>(all: Map<string, T>, panel: string, one: T): () => void {
  all.set(panel, one)
  return () => {
    if (all.get(panel) === one) all.delete(panel)
  }
}

export const onFindInside = (panel: string, open: () => void) => keep(searches, panel, open)

export function findInside(panel: string): boolean {
  const open = searches.get(panel)
  open?.()
  return !!open
}

export const onFindAsked = (panel: string, ask: AskFind) => keep(pages, panel, ask)
export const askerOf = (panel: string) => pages.get(panel) ?? null

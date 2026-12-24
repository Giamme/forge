// The addresses visited last and the commands used last, for the palette (Z27): the last first, each once, while the app
// runs. A selection inside a page (?task=, ?t=) counts as the page it is on, as Back does.
import { format, samePath, parse } from './address'

const KEEP = 12

export class RecentAddresses {
  private list: string[] = []

  // visit notes an address the app shows. One that only changes the selection of the address before it
  // takes that one's place.
  visit(address: string) {
    const a = parse(address)
    if (!a) return
    const text = format(a)
    const last = this.list[0] !== undefined ? parse(this.list[0]) : null
    if (last && samePath(last, a)) this.list.shift()
    this.list = [text, ...this.list.filter((x) => x !== text)].slice(0, KEEP)
  }

  all(): readonly string[] {
    return this.list
  }
}

// track keeps recent in step with a store's address until the returned function is called.
export function track(recent: RecentAddresses, store: { subscribe(listener: () => void): () => void; address(): Parameters<typeof format>[0] }): () => void {
  let shown = ''
  const take = () => {
    const now = format(store.address())
    if (now === shown) return
    shown = now
    recent.visit(now)
  }
  take()
  return store.subscribe(take)
}

// recentAddresses is the app's one list.
export const recentAddresses = new RecentAddresses()

// UsedCommands are the commands picked last in the palette, the last first, by their results' ids: it offers them again
// before anything is typed.
export class UsedCommands {
  private list: string[] = []

  use(id: string) {
    this.list = [id, ...this.list.filter((other) => other !== id)].slice(0, KEEP)
  }

  all(): readonly string[] {
    return this.list
  }
}

export const usedCommands = new UsedCommands()

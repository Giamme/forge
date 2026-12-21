// What an address may name (Z32). An address comes from outside the page: a link, a notification,
// `forge dash open`, a hash typed in the address bar. Its segments are decoded, so one can hold a "/",
// a "?" or a "%" that a read built from it would take as part of its path. Each item a page's pattern
// names is held to the shape of that kind of item here, before the page is shown and before any read
// or arrangement is made from it; an address that fails is no page, and the app goes to the nearest
// one above it. Known items (the runs forge lists) are matched afterwards, by the store.
import { RUN_KEY } from '@/lib/live'

// A plain item: letters, digits, dot, underscore and dash, starting with a letter or a digit. No "/",
// no "..", nothing to decode.
const PLAIN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/
// An extension's id and its panels' ids, as the app's manifest check allows them.
const EXTENSION = /^[a-z][a-z0-9-]{1,31}$/
const PANEL = /^[a-z][a-z0-9-]{0,31}$/

// ITEMS is the shape of each item a page's pattern names, by the page and the parameter. A parameter
// that is not listed is a tab, a step or a section, which the page matches against its own list.
const ITEMS: Record<string, Record<string, RegExp>> = {
  'runs/run': { run: RUN_KEY },
  'projects/project': { project: PLAIN },
  'extensions/panel': { extension: EXTENSION, panel: PANEL },
  workspaces: { workspace: PLAIN },
  terminals: { view: PLAIN },
}

// wellFormed says whether each item that params names for the page has its kind's shape.
export function wellFormed(pageId: string, params: Record<string, string>): boolean {
  const shapes = ITEMS[pageId]
  if (!shapes) return true
  return Object.entries(shapes).every(([name, shape]) => params[name] === undefined || shape.test(params[name]))
}

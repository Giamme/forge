// The keyboard map (#309): every command of the app with its keys, from the one table in keys.ts. The
// `?` key shows it over the desk; Settings shows the same map.
import { Fragment } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Kbd } from '@/components/ui/kbd'
import { useWorkbench } from './context'
import { KEYS_HERE } from '@/panels/terminal-parts'
import { available, chordsFor, commandsHere, describe, historyKeys, IN_LIST, IN_PALETTE, IN_TERMINAL, KEY_GROUPS, ON_PAGE, platform, words, type Command } from './keys'
import { BAR_AREAS } from './pages'

// The app's own modifier, as the chords beside it are written.
const OWN = platform() === 'mac' ? '⌘ or ⌥⇧' : 'Alt Shift'

export function KeysSheet() {
  const store = useWorkbench()
  return (
    <Dialog open={store.keysOpen} onOpenChange={(open) => store.setKeys(open)}>
      <DialogContent top className="w-[min(720px,100%)]">
        <div className="flex flex-col gap-1 border-b border-rule-2 px-4 pt-4 pb-3">
          <DialogTitle>Keyboard keys</DialogTitle>
          <DialogDescription>
            In a field, a key that would write there is the field’s. In a terminal, only those with {OWN} are the app’s.
          </DialogDescription>
        </div>
        <div className="min-h-0 overflow-y-auto px-4 py-3">
          <KeyboardMap />
        </div>
      </DialogContent>
    </Dialog>
  )
}

interface Row {
  what: string
  // keys are the chords that do it, the one tooltips show first.
  keys: string[]
}

// rowsOf is a group of the keyboard map as rows: the areas by name, and Back and Forward (the
// browser's own keys).
function rowsOf(kinds: Command['kind'][]): Row[] {
  const rows: Row[] = []
  for (const kind of kinds) {
    if (kind === 'area') {
      BAR_AREAS.forEach((area, index) => rows.push({ what: area.title, keys: chordsOf({ kind: 'area', index }) }))
      continue
    }
    if (kind === 'view') {
      for (const index of [0, 1]) rows.push({ what: `Your view ${index + 1} on the bar`, keys: chordsOf({ kind: 'view', index }) })
      continue
    }
    const seen = new Set<string>()
    for (const command of commandsHere()) {
      const id = JSON.stringify(command)
      if (command.kind !== kind || !available(command) || seen.has(id)) continue
      seen.add(id)
      rows.push({ what: words(command), keys: chordsOf(command) })
    }
  }
  const { back, forward } = historyKeys()
  if (kinds.includes('area')) rows.push({ what: 'Back', keys: [back] }, { what: 'Forward', keys: [forward] })
  return rows
}

const chordsOf = (command: Command): string[] => chordsFor(command).map((chord) => describe(chord))

// The keys of a terminal's own, which it takes before the program in it.
const inTerminal = (): Row[] => {
  const { copy, paste, find, link, bigger, smaller, line } = KEYS_HERE()
  return [
    { what: 'Copy what is selected', keys: [copy] },
    { what: 'Paste', keys: [paste] },
    { what: 'Find', keys: [find] },
    { what: 'Open a link', keys: [link] },
    { what: 'Bigger or smaller text', keys: [bigger, smaller] },
    { what: 'A new line in a harness, without sending', keys: [line] },
  ]
}

const fixed = (keys: [string, string][]): Row[] => keys.map(([chords, what]) => ({ what, keys: chords.split(' or ') }))

// The groups are of very different lengths, so they fill columns of text rather than the cells of a grid: a short
// group leaves no hole beside a long one.
export function KeyboardMap() {
  const groups = [
    ...KEY_GROUPS.map((g) => ({ title: g.title, rows: [...rowsOf(g.kinds), ...(g.title === IN_TERMINAL ? inTerminal() : [])] })),
    { title: 'On a page', rows: fixed(ON_PAGE) },
    { title: 'In a list or a table', rows: fixed(IN_LIST) },
    { title: 'In the palette', rows: fixed(IN_PALETTE) },
  ]
  return (
    <div className="-mb-4 columns-[300px] gap-x-6">
      {groups.map((group) => (
        <section key={group.title} aria-label={group.title} className="flex break-inside-avoid flex-col pb-4">
          <h3 className="m-0 pb-1 label-small text-muted-foreground">{group.title}</h3>
          <dl className="m-0 flex flex-col">
            {group.rows.map((row) => (
              <div key={row.what} className="flex min-h-7 items-center gap-3 border-b border-rule py-1 last:border-b-0">
                <dt className="min-w-0 flex-1 text-[13px] text-ink">{row.what}</dt>
                <dd className="m-0 flex-none text-[11.5px] text-muted-foreground">
                  {row.keys.map((keys, i) => (
                    <Fragment key={keys}>
                      {i > 0 && ' or '}
                      <Kbd>{keys}</Kbd>
                    </Fragment>
                  ))}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  )
}

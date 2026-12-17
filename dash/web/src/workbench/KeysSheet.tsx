// The keyboard map (#309): every command of the app with its keys, from the one table in keys.ts. The
// `?` key shows it over the desk; Settings shows the same map.
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Kbd } from '@/components/ui/kbd'
import { useWorkbench } from './context'
import { available, IN_PALETTE, KEY_GROUPS, KEYMAP, shortcut, words, type Command } from './keys'
import { RAIL_PANELS, type WorkbenchStore } from './store'

export function KeysSheet() {
  const store = useWorkbench()
  return (
    <Dialog open={store.keysOpen} onOpenChange={(open) => store.setKeys(open)}>
      <DialogContent top className="w-[min(720px,100%)]">
        <div className="flex flex-col gap-1 border-b border-rule-2 px-4 pt-4 pb-3">
          <DialogTitle>Keyboard keys</DialogTitle>
          <DialogDescription>No key acts while you type in a field; in a terminal only the workbench's own keys do.</DialogDescription>
        </div>
        <div className="min-h-0 overflow-y-auto px-4 py-3">
          <KeyboardMap store={store} />
        </div>
      </DialogContent>
    </Dialog>
  )
}

interface Row {
  what: string
  keys: string
}

// rowsOf is a group of the keyboard map as rows: the bank's layouts and the rail's panels by name.
function rowsOf(store: WorkbenchStore, kinds: Command['kind'][]): Row[] {
  const rows: Row[] = []
  for (const kind of kinds) {
    if (kind === 'layout') {
      store
        .layouts()
        .slice(0, 9)
        .forEach((layout, index) => rows.push({ what: `The ${layout.name} layout`, keys: shortcut({ kind: 'layout', index }) ?? '' }))
      continue
    }
    if (kind === 'panel') {
      RAIL_PANELS.forEach((def, index) => {
        const keys = shortcut({ kind: 'panel', index })
        if (keys) rows.push({ what: `Show or hide ${def.title}`, keys })
      })
      continue
    }
    for (const [, command] of KEYMAP) if (command.kind === kind && available(command)) rows.push({ what: words(command), keys: shortcut(command) ?? '' })
  }
  return rows
}

export function KeyboardMap({ store }: { store: WorkbenchStore }) {
  const groups = [...KEY_GROUPS.map((g) => ({ title: g.title, rows: rowsOf(store, g.kinds) })), { title: 'In the palette', rows: IN_PALETTE.map(([keys, what]) => ({ keys, what })) }]
  return (
    <div className="grid gap-x-6 gap-y-4 [grid-template-columns:repeat(auto-fill,minmax(300px,1fr))]">
      {groups.map((group) => (
        <section key={group.title} aria-label={group.title} className="flex flex-col">
          <h3 className="m-0 pb-1 label-small text-muted-foreground">{group.title}</h3>
          <dl className="m-0 flex flex-col">
            {group.rows.map((row) => (
              <div key={row.what} className="flex min-h-7 items-center gap-3 border-b border-rule py-1 last:border-b-0">
                <dt className="min-w-0 flex-1 text-[13px] text-ink">{row.what}</dt>
                <dd className="m-0 flex-none">
                  <Kbd>{row.keys}</Kbd>
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  )
}

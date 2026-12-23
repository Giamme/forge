// Where it shows: each piece an extension adds to the app, the place it shows in, a key that opens it there
// and a box that hides that piece only. Hiding is how you see the app, so it works in read-only mode too.
import { Button } from '@/components/ui/button'
import { HIDDEN_KEY, isHidden, isHiddenPieces, withPiece } from '@/lib/extension-hidden'
import type { Extension } from '@/lib/extensions'
import { usePref } from '@/lib/prefs'
import { cn } from '@/lib/utils'
import { useCommands } from '@/workbench/context'
import { usePanels } from '@/workbench/registry'
import { Section } from './extension-parts'
import { piecesOf } from './extension-words'

export function WhereItShows({ extension: e }: { extension: Extension }) {
  usePanels() // a workspace's name arrives once its file is read
  const commands = useCommands()
  const [hidden, setHidden] = usePref(HIDDEN_KEY, {}, isHiddenPieces)
  const pieces = piecesOf(e)
  if (!pieces.length) return null
  const places = new Set(pieces.map((p) => p.where)).size
  const on = e.state === 'on'
  return (
    <Section
      title="Where it shows"
      slot="where-it-shows"
      count={`${pieces.length} ${pieces.length === 1 ? 'piece' : 'pieces'} in ${places} ${places === 1 ? 'place' : 'places'}`}
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] table-fixed border-collapse text-left text-body">
          <colgroup>
            <col className="w-[30%]" />
            <col />
            <col className="w-[132px]" />
            <col className="w-[136px]" />
          </colgroup>
          <thead>
            <tr className="border-b border-rule label-small text-muted-foreground">
              <th scope="col" className="py-1.5 pr-3 font-normal">
                Where
              </th>
              <th scope="col" className="py-1.5 pr-3 font-normal">
                What it adds
              </th>
              <th scope="col" className="py-1.5 pr-3 font-normal">
                Slot
              </th>
              <th scope="col" className="py-1.5 font-normal">
                Shown
              </th>
            </tr>
          </thead>
          <tbody>
            {pieces.map((p, index) => {
              const shown = !isHidden(e.id, p.name, hidden)
              const what = `${p.kind}: ${p.title}`
              // The place is named once for the pieces that share it, one after the other.
              const again = index > 0 && pieces[index - 1].where === p.where
              return (
                <tr key={p.name} className="group/row h-8 border-b border-rule hover:bg-module-2">
                  <td className={cn('pr-3 text-pretty', again ? 'text-muted-foreground' : 'text-ink')}>{p.where}</td>
                  <td className="pr-3">
                    <span className="text-muted-foreground">{p.kind}: </span>
                    <span className={shown ? 'text-ink-strong' : 'text-ink-2'}>{p.title}</span>
                  </td>
                  <td className="truncate pr-3 mono-code text-muted-foreground">{p.slot}</td>
                  <td>
                    <span className="flex items-center gap-2">
                      <label className="flex min-w-[68px] items-center gap-2 mono-meta text-ink-2">
                        <input
                          type="checkbox"
                          aria-label={`Show ${what}`}
                          checked={shown}
                          onChange={(event) => setHidden(withPiece(hidden, e.id, p.name, event.target.checked))}
                          className="accent-route"
                        />
                        {shown ? 'Shown' : 'Hidden'}
                      </label>
                      {on && shown && p.opens && (
                        <Button variant="ghost" size="sm" aria-label={`Open ${p.title}`} onClick={() => commands.openPanel(p.opens!)}>
                          Open
                        </Button>
                      )}
                    </span>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="m-0 text-[12px] text-muted-foreground">Unticking a row hides that piece only. An extension never replaces, hides or reorders a part of Forge.</p>
    </Section>
  )
}

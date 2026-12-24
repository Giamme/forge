// "What moved" (Z29): for a user of the earlier app, once, after the move (migrate-v1.ts), a sheet with
// where each entry of the old rail and each layout is now, each a link to its address. Shown again from
// the palette or Settings (store.setMoved).
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { usePref, usePrefsStore } from '@/lib/prefs'
import { useWorkbench } from './context'
import { MOVED_KEY, type Moved, type MovedLayout } from './migrate-v1'
import { tour } from './tour'

const isMoved = (value: unknown): value is Moved =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as Moved).at === 'number' &&
  Array.isArray((value as Moved).layouts) &&
  (value as { layouts: unknown[] }).layouts.every(isMovedLayout)

const isMovedLayout = (value: unknown): value is MovedLayout =>
  typeof value === 'object' && value !== null && (['from', 'name', 'address'] as const).every((key) => typeof (value as MovedLayout)[key] === 'string')

// Where the old rail's entries are now.
const RAIL: { was: string; now: string; address: string }[] = [
  { was: 'Needs you', now: 'Home, and Waiting for you in the Runs sidebar', address: '#/home' },
  { was: 'Runs', now: 'Runs', address: '#/runs/all' },
  { was: 'Projects', now: 'Projects', address: '#/projects' },
  { was: 'Terminals', now: 'Terminals, in views of tiles', address: '#/terminals' },
  { was: 'Models', now: 'Library › Models', address: '#/library/models' },
  { was: 'Harnesses', now: 'Library › Harnesses', address: '#/library/harnesses' },
  { was: 'Skills', now: 'Library › Skills', address: '#/library/skills' },
  { was: 'Agents', now: 'Library › Agents', address: '#/library/agents' },
  { was: 'Extensions', now: 'Extensions', address: '#/extensions/manage' },
  { was: 'Worktrees', now: "A project's Worktrees tab", address: '#/projects' },
  { was: 'Disk', now: 'Settings › Storage', address: '#/settings/storage' },
]

// Where the old layouts are now: each is an area's page; its arrangement is a template of New workspace.
const LAYOUTS: { was: string; now: string; address: string }[] = [
  { was: 'Home', now: 'Home', address: '#/home' },
  { was: 'Run', now: "A run's page", address: '#/runs' },
  { was: 'Review', now: "A run's Changes tab", address: '#/runs' },
  { was: 'Terminals', now: 'Terminals', address: '#/terminals' },
  { was: 'Harnesses', now: 'Library › Harnesses', address: '#/library/harnesses' },
]

export function WhatMoved() {
  const store = useWorkbench()
  const prefs = usePrefsStore()
  const [kept] = usePref<Moved | null>(MOVED_KEY, null, isMoved)
  const open = store.movedOpen || (kept !== null && !kept.seen)
  const close = () => {
    if (kept && !kept.seen) void prefs.set(MOVED_KEY, { ...kept, seen: true })
    store.setMoved(false)
  }
  const go = (address: string) => {
    close()
    store.go(address)
  }
  const yours = kept?.layouts ?? []
  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent top className="w-[min(680px,100%)]">
        <div className="flex flex-col gap-1 border-b border-rule-2 px-4 pt-4 pb-3">
          <DialogTitle>What moved</DialogTitle>
          <DialogDescription>
            The app is in areas now: the bar on the left opens one, and its sidebar lists what is in it. Each view has an address, and going
            somewhere never rearranges a page. Here is where each thing you used is.
          </DialogDescription>
        </div>
        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-4 py-3">
          {yours.length > 0 && <Moves title="Your layouts are workspaces now" rows={yours.map((l) => ({ was: l.from, now: `Workspaces › ${l.name}`, address: l.address }))} go={go} />}
          <Moves title="The rail" rows={RAIL} go={go} />
          <Moves title="The layouts" rows={LAYOUTS} go={go} note="Their arrangements are templates under New workspace, in Workspaces." />
        </div>
        <div className="flex flex-wrap gap-1.5 border-t border-rule-2 px-4 py-3">
          <Button onClick={close}>Got it</Button>
          {/* Someone who comes from the old app never sees Setup, which leaves the tour due: it is here. */}
          <Button
            variant="outline"
            onClick={() => {
              close()
              tour.start()
            }}
          >
            Take the tour
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function Moves({ title, rows, go, note }: { title: string; rows: { was: string; now: string; address: string }[]; go(address: string): void; note?: string }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="m-0 label-small text-muted-foreground">{title}</h3>
      <table className="w-full border-collapse text-body">
        <thead className="sr-only">
          <tr>
            <th scope="col">Was</th>
            <th scope="col">Now</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={`${row.was} ${row.address}`} className="border-b border-rule last:border-b-0">
              <td className="w-44 py-1.5 pr-3 align-top text-ink-2">{row.was}</td>
              <td className="py-1.5 align-top">
                <a
                  href={row.address}
                  className="text-ink-strong underline decoration-dotted underline-offset-2 hover:decoration-solid"
                  onClick={(event) => {
                    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
                    event.preventDefault()
                    go(row.address)
                  }}
                >
                  {row.now}
                </a>
                <span className="ml-2 mono-code text-muted-foreground">{row.address}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {note && <p className="m-0 text-body text-muted-foreground">{note}</p>}
    </section>
  )
}

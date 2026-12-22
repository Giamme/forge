// WorkspacesHome is the page of all workspaces: the user's own and those that extensions bring, each as a small picture
// of its arrangement, and the ways to a new one: ready ones for a job, a blank page, a file, and the earlier app's
// layouts.
import { useEffect, useId, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { Icon, type IconName } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { useRuns } from '@/lib/live'
import { runTitle } from '@/lib/runview'
import { useScrollFocus } from '@/lib/scroll-focus'
import { cn } from '@/lib/utils'
import { AddressLink } from '@/panels/home-parts'
import { withQuery } from './address'
import { panelCount, shapeOf, templateArrangement } from './arrangement-picture'
import { ArrangementPicture } from './ArrangementPicture'
import { useWorkbench } from './context'
import { importWorkspaceFile, READ_ONLY, useMakeWorkspace } from './new-workspace'
import { WorkspaceFile } from './NewWorkspace'
import type { LayoutEntry, WorkbenchStore } from './store'
import { EARLIER_TEMPLATES, JOB_TEMPLATES, type Template } from './templates'
import { NameDialog, WorkspaceMenu, type Naming } from './WorkspaceHeader'

export function WorkspacesHome() {
  const store = useWorkbench()
  const scroller = useScrollFocus<HTMLDivElement>()
  const all = store.workspaces()
  const mine = all.filter((w) => w.user)
  const theirs = all.filter((w) => !w.user)
  return (
    <div ref={scroller} role="region" aria-label="Workspaces" data-slot="workspaces-home" className="@container h-full overflow-y-auto">
      <div className="mx-auto flex max-w-[1180px] flex-col gap-7 px-5 py-5">
        {mine.length > 0 && (
          <Shelf title="Yours" count={mine.length}>
            {mine.map((w) => (
              <WorkspaceCard key={w.id} store={store} workspace={w} />
            ))}
          </Shelf>
        )}
        {theirs.length > 0 && (
          <Shelf title="From extensions" count={theirs.length}>
            {theirs.map((w) => (
              <WorkspaceCard key={w.id} store={store} workspace={w} />
            ))}
          </Shelf>
        )}
        <Ways store={store} />
      </div>
    </div>
  )
}

// Shelf is a row of cards that wraps, under its heading.
function Shelf({ title, count, about, children }: { title: string; count?: number; about?: string; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <div>
        <h2 id={id} className="m-0 text-panel text-ink-strong">
          {title} {count !== undefined && <span className="ml-1 font-mono text-[12px] font-normal text-muted-foreground">{count}</span>}
        </h2>
        {about && <p className="m-0 mt-0.5 max-w-[78ch] text-body text-ink-2">{about}</p>}
      </div>
      <Cards>{children}</Cards>
    </section>
  )
}

function Cards({ children }: { children: ReactNode }) {
  return <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(236px,1fr))] gap-3 p-0">{children}</ul>
}

// Card is a picture over a name that opens it: the name's link or key takes the whole card.
function Card({ picture, name, more, children, className, ...props }: { picture: ReactNode; name: ReactNode; more?: ReactNode; children?: ReactNode } & Omit<React.ComponentProps<'li'>, 'name'>) {
  return (
    <li
      className={cn(
        'relative flex min-w-0 flex-col gap-2 rounded-panel border border-rule bg-module p-2 hover:border-rule-2 hover:bg-module-2 has-[[data-opens]:focus-visible]:ring-2 has-[[data-opens]:focus-visible]:ring-route',
        className,
      )}
      {...props}
    >
      {picture}
      <div className="flex min-w-0 flex-col px-1 pb-1">
        <div className="flex min-h-7 items-center gap-1">
          {name}
          {more}
        </div>
        {children}
      </div>
    </li>
  )
}

const OPENS = 'min-w-0 truncate text-left text-item text-ink-strong no-underline outline-none after:absolute after:inset-0 after:rounded-panel hover:no-underline'

function WorkspaceCard({ store, workspace }: { store: WorkbenchStore; workspace: LayoutEntry }) {
  const { id, name, extension } = workspace
  const { shape: kept, panels: version } = store.workspaceKept(id) ?? {}
  const shape = useMemo(() => shapeOf(kept, version), [kept, version])
  const runs = useRuns().value?.runs
  const shows = store.workspaceShows(id)
  const run = shows ? runs?.find((r) => r.key === shows) : undefined
  const count = panelCount(shape)
  return (
    <Card
      data-workspace={id}
      picture={<ArrangementPicture shape={shape} />}
      name={
        <span className="flex min-w-0 flex-1">
          <AddressLink href={`#/workspaces/${id}`} data-opens className={OPENS}>
            {name}
          </AddressLink>
        </span>
      }
      more={<WorkspaceMenu store={store} id={id} className="relative -mr-1" />}
    >
      <p className="m-0 truncate text-[12px] leading-[18px] text-muted-foreground">
        {[count ? `${count} ${count === 1 ? 'panel' : 'panels'}` : 'Empty', extension && `from ${extension}`, run && `shows ${runTitle(run)}`].filter(Boolean).join(' · ')}
      </p>
    </Card>
  )
}

// Ways are the ways to a new workspace. An address that asks for them (WAYS) brings them into view.
function Ways({ store }: { store: WorkbenchStore }) {
  const { make, making } = useMakeWorkspace(store)
  const [naming, setNaming] = useState<Naming>(null)
  const [earlier, setEarlier] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const readOnly = store.saved.readOnly
  const off = readOnly || making
  const address = store.address()
  const asked = address.query.get === 'new'
  useEffect(() => {
    if (!asked) return
    box.current?.scrollIntoView?.({ block: 'start' })
    box.current?.querySelector<HTMLElement>('[data-opens]')?.focus({ preventScroll: true })
    store.go(withQuery(store.address(), { get: null }), { replace: true })
  }, [asked, store])
  const template = (t: Template) => (
    <Card
      key={t.id}
      data-template={t.id}
      picture={<ArrangementPicture shape={templateArrangement(t.id)} />}
      name={<Way icon="plus" disabled={off} describedBy={t.about ? `about-${t.id}` : undefined} onClick={() => make(t)} name={t.name} />}
    >
      {t.about && <About id={`about-${t.id}`}>{t.about}</About>}
    </Card>
  )
  return (
    <div ref={box} className="flex scroll-mt-5 flex-col gap-3">
      <Shelf title="New workspace" about="A workspace is a page of your own: any panels, anywhere, kept under a name. Going somewhere else never changes it. Start from one of these, then move, add and close panels as you like.">
        {JOB_TEMPLATES.map(template)}
        <Card picture={<Blank icon="plus" />} name={<Way disabled={off} describedBy="about-blank" onClick={() => setNaming({ kind: 'blank' })} name="Blank" />}>
          <About id="about-blank">An empty page. Add panel in the page header puts any panel on it.</About>
        </Card>
        <FileCard store={store} disabled={off} onChoose={() => file.current?.click()} />
      </Shelf>
      {readOnly && <p className="m-0 text-body text-ink-2">{READ_ONLY}.</p>}
      <div className="flex flex-col items-start gap-3">
        <Button variant="ghost" size="sm" aria-expanded={earlier} onClick={() => setEarlier(!earlier)} className="-ml-2">
          <Icon name={earlier ? 'chev-d' : 'chev-r'} size={12} />
          The earlier app’s layouts{' '}
          <span className="font-mono text-[11px] font-normal text-muted-foreground">{EARLIER_TEMPLATES.length}</span>
        </Button>
        {earlier && (
          <div className="w-full">
            <Cards>{EARLIER_TEMPLATES.map(template)}</Cards>
          </div>
        )}
      </div>
      <p className="m-0 text-body text-ink-2">Any page of the app can be kept as one too: Save as a workspace, in the menu at the right end of its header.</p>
      <WorkspaceFile input={file} store={store} />
      <NameDialog store={store} naming={naming} onDone={() => setNaming(null)} />
    </div>
  )
}

// Way is a new workspace's name as the key that makes it.
function Way({ name, icon, disabled, describedBy, onClick }: { name: string; icon?: IconName; disabled: boolean; describedBy?: string; onClick(): void }) {
  return (
    <>
      <button type="button" data-opens disabled={disabled} aria-describedby={describedBy} onClick={onClick} className={cn(OPENS, 'cursor-pointer border-0 bg-transparent p-0 disabled:cursor-default disabled:text-muted-foreground')}>
        {name}
      </button>
      <span className="flex-1" />
      {icon && <Icon name={icon} size={14} className="flex-none text-muted-foreground" />}
    </>
  )
}

function About({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} className="m-0 text-[12px] leading-[18px] text-ink-2">
      {children}
    </p>
  )
}

// Blank is the picture of what has none.
function Blank({ icon, lit }: { icon: IconName; lit?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn('flex aspect-[16/9] w-full items-center justify-center rounded-small border border-dashed border-rule-2 bg-desk text-muted-foreground', lit && 'border-route bg-module-2 text-ink-strong')}
    >
      <Icon name={icon} size={18} />
    </span>
  )
}

// FileCard makes a workspace from an exported file: chosen, or dropped on the card.
function FileCard({ store, disabled, onChoose }: { store: WorkbenchStore; disabled: boolean; onChoose(): void }) {
  const [over, setOver] = useState(false)
  const carries = (event: DragEvent) => !disabled && event.dataTransfer.types.includes('Files')
  return (
    <Card
      onDragOver={(event) => {
        if (!carries(event)) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'copy'
        setOver(true)
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false)
      }}
      onDrop={(event) => {
        setOver(false)
        if (!carries(event)) return
        event.preventDefault()
        const [dropped] = event.dataTransfer.files
        if (dropped) void importWorkspaceFile(store, dropped)
      }}
      picture={<Blank icon="folder" lit={over} />}
      name={<Way disabled={disabled} describedBy="about-file" onClick={onChoose} name="From a file" />}
    >
      <About id="about-file">One that Export made, here or on another machine. Choose it, or drop it here.</About>
    </Card>
  )
}

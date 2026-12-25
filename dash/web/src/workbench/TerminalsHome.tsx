// TerminalsHome is what a Terminals view with no tile shows: each harness on this machine and a shell to open, the
// sessions that run without a tile here, and the runs at work to follow. A view that follows a run says what that run
// is doing instead, since its tiles come by themselves.
import { useEffect, useId, useState, type ReactNode } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Strip } from '@/components/forge/strip'
import { Icon } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { repoName, repoOf } from '@/lib/forge'
import { useHarnesses, type Found } from '@/lib/harnesses'
import { SHELL, useLaunchHarness, useLaunchModels } from '@/lib/launch'
import { useRun, useRuns, useTopic } from '@/lib/live'
import { usePref } from '@/lib/prefs'
import { endingOf } from '@/lib/results'
import { runTitle } from '@/lib/runview'
import { countAtWork, RUN_STATES, runState, stripOf } from '@/lib/status'
import { namesOf } from '@/lib/terminal-names'
import { SHELL_KEY, terminalLamp, turnSeconds, type TerminalList } from '@/lib/terminals'
import { span, useNow } from '@/lib/time'
import { atWorkIn } from '@/lib/transcript'
import { cn } from '@/lib/utils'
import { listed } from '@/lib/words'
import { harnessLamp, usePicked } from '@/panels/harness-logic'
import { AddressLink, TextLink } from '@/panels/home-parts'
import { LaunchFolder } from '@/panels/launch-folder'
import { useLaunchFolder } from '@/panels/terminal-parts'
import { useWorkbench } from './context'
import { focusEmptyView } from './panel-focus'
import { Cards, PageBlock, PageColumn } from './page-parts'
import type { WorkbenchStore } from './store'
import { didNotStart, launchFrom } from './terminal-for'
import type { TerminalViewDef } from './terminal-views'
import { useNoTerminal } from './use-tile'

export function TerminalsHome() {
  const store = useWorkbench()
  const view = store.terminalView()
  if (view?.follows) return <NothingAtWork store={store} view={view} run={view.follows} />
  return (
    <PageColumn name="No terminal in this view" slot="tiles-empty">
      <OpenOne store={store} />
      <StillRunning store={store} />
      <FollowOne store={store} />
    </PageColumn>
  )
}

const HARNESSES = '#/library/harnesses/installed'
const baseOf = (path: string) => path.replace(/[/\\]+$/, '').split(/[/\\]/).pop() || path
const isText = (value: unknown): value is string => typeof value === 'string'

// useMainKey gives the keys to the view's main key (data-main), once it is there and each time that it is another one, while
// nothing else has them: who comes here by a key goes on by one.
function useMainKey(main: string | undefined) {
  useEffect(() => {
    const at = document.activeElement
    if (main && (at === document.body || at?.closest('[data-session]'))) focusEmptyView()
  }, [main])
}

// OpenOne is a card for each harness of this machine and one for a shell. The folder is one for all of them. The card
// opened last has the page's main key.
function OpenOne({ store }: { store: WorkbenchStore }) {
  const report = useHarnesses()
  const { dir } = useLaunchFolder()
  const [, pick] = usePicked(report) // the harness the Library shows
  const [last, setLast] = useLaunchHarness()
  const [usual] = useLaunchModels()
  const [models, setModels] = useState<Record<string, string>>({}) // as picked here, for this session
  const [starting, setStarting] = useState<string | null>(null)
  const [shell] = usePref(SHELL_KEY, '', isText)
  const folder = useId()
  const readOnly = useNoTerminal()
  const locked = store.locked()
  const installed = (report?.harnesses ?? []).filter((f) => f.state !== 'missing')
  const others = (report?.harnesses ?? []).filter((f) => f.state === 'missing').map((f) => f.id)
  const main = installed.some((f) => f.id === last) ? last : SHELL
  const modelOf = (found: Found) => {
    const wanted = models[found.id] ?? usual[found.id]
    return found.models?.some((row) => row.alias === wanted) ? wanted : ''
  }
  const open = (harness: string, model = '') => {
    setLast(harness)
    setStarting(harness)
    void store
      .startTile(launchFrom({ harness, dir, model }))
      .catch(didNotStart)
      .finally(() => setStarting(null))
  }
  useMainKey(main)
  const key = (harness: string, words: string, model?: string) => (
    <Button size="sm" variant={harness === main ? 'default' : 'outline'} data-main={harness === main || undefined} disabled={readOnly || locked || starting !== null} aria-busy={starting === harness || undefined} onClick={() => open(harness, model)}>
      {words}
    </Button>
  )
  return (
    <PageBlock
      title="Open a session"
      about="Your own harness, as in any terminal, or a shell. Sessions live in the app: they keep running when the page reloads, and when you close their tile."
      action={
        <div className="flex w-[264px] max-w-full items-center gap-2">
          <label htmlFor={folder} className="label-small text-muted-foreground">
            In
          </label>
          <LaunchFolder id={folder} className="flex-1" />
        </div>
      }
    >
      <Cards>
        {installed.map((found) => {
          const lamp = harnessLamp(found)
          const model = modelOf(found)
          return (
            <Session
              key={found.id}
              name={found.id}
              lamp={<Lamp state={lamp.state} label={lamp.word} />}
              meta={found.version ?? ''}
              about={
                found.models?.length ? (
                  <NativeSelect
                    wide
                    size="sm"
                    aria-label={`Model of the ${found.id} session`}
                    value={model}
                    onChange={(event) => setModels({ ...models, [found.id]: event.target.value })}
                    className={cn(model && 'font-mono')}
                  >
                    <NativeSelectOption value="">Its default model</NativeSelectOption>
                    {found.models.map((row) => (
                      <NativeSelectOption key={row.alias} value={row.alias} title={row.model}>
                        {row.alias}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                ) : (
                  'With its own default model'
                )
              }
              note={
                lamp.state !== 'green' && (
                  <AddressLink href={HARNESSES} onOpen={() => (pick(found.id), store.go(HARNESSES))} title={`See what to do about ${found.id}`} className="min-w-0 truncate text-[12px] text-warn-ink underline underline-offset-2 hover:text-warn-ink">
                    {lamp.word}
                  </AddressLink>
                )
              }
            >
              {key(found.id, `Open ${found.id}`, model)}
            </Session>
          )
        })}
        <Session name="Shell" lamp={<Icon name="term" size={14} className="text-muted-foreground" />} meta="" about={shell ? <span className="mono-value">{baseOf(shell)}</span> : 'The one your account uses'}>
          {key(SHELL, 'New terminal')}
        </Session>
      </Cards>
      {readOnly ? (
        <p className="m-0 text-body text-ink-2">The app is read-only: it opens no terminal.</p>
      ) : locked ? (
        <p className="m-0 text-body text-ink-2">This view is locked, so nothing opens in it. Unlock it in the menu at the right end of the page header.</p>
      ) : !report ? (
        <p className="m-0 text-body text-muted-foreground">Looking for the harnesses of this machine.</p>
      ) : others.length > 0 ? (
        <p className="m-0 text-body text-muted-foreground">
          {installed.length ? 'Not on this machine: ' : 'No harness was found on this machine. forge works with '}
          {listed(others)}. <TextLink href="#/library/harnesses/marketplace">Install one</TextLink>
        </p>
      ) : null}
    </PageBlock>
  )
}

// Session is a card: what opens, with which model, and the key that opens it.
function Session({ name, lamp, meta, about, note, children }: { name: string; lamp: ReactNode; meta: string; about: ReactNode; note?: ReactNode; children: ReactNode }) {
  return (
    <li data-session={name} className="flex min-w-0 flex-col gap-2.5 rounded-panel border border-rule bg-module p-3">
      <div className="flex min-w-0 items-center gap-2">
        <span className="flex w-3.5 flex-none justify-center">{lamp}</span>
        <h3 className="m-0 min-w-0 truncate text-item text-ink-strong">{name}</h3>
        <span className="min-w-0 flex-1 truncate text-right mono-meta text-muted-foreground">{meta}</span>
      </div>
      <div className="flex min-h-[26px] items-center text-body text-ink-2">{about}</div>
      <div className="flex items-center gap-2">
        {children}
        {note}
      </div>
    </li>
  )
}

// Rows is a list whose rows each do one thing: the word at the end of the row says what. What the rows say
// before it stands in columns, which className names: the row's title, its facts, that word.
function Rows({ label, className, children }: { label: string; className: string; children: ReactNode }) {
  return (
    <ul aria-label={label} className={cn('m-0 grid list-none gap-x-4 overflow-hidden rounded-panel border border-rule bg-module p-0', className)}>
      {children}
    </ul>
  )
}

function Row({ lamp, title, about, verb, onClick, children }: { lamp: ReactNode; title: string; about?: string; verb: string; onClick(): void; children: ReactNode }) {
  return (
    <li className="col-span-full grid grid-cols-subgrid border-t border-rule first:border-t-0">
      <button
        type="button"
        title={title}
        onClick={onClick}
        className="col-span-full grid min-h-11 cursor-pointer grid-cols-subgrid items-center border-0 bg-transparent px-3 py-1.5 text-left text-ink outline-none hover:bg-module-2 focus-visible:ring-2 focus-visible:ring-route focus-visible:ring-inset"
      >
        <span className="flex min-w-0 items-center gap-2">
          {lamp} <span className="min-w-0 truncate text-item text-ink-strong">{title}</span>{' '}
          {about && <span className="min-w-0 flex-[0_100_auto] truncate text-body text-ink-2">{about}</span>}
        </span>{' '}
        {children}{' '}
        <span className="-col-start-2 flex max-w-72 min-w-0 items-center justify-end gap-1 label-key text-ink-2">
          <span className="truncate">{verb}</span>
          <Icon name="chev-r" size={12} className="flex-none" />
        </span>
      </button>
    </li>
  )
}

const FACT = 'hidden truncate mono-meta text-muted-foreground @[640px]:block'

// StillRunning are the app's sessions that have no tile in this view.
function StillRunning({ store }: { store: WorkbenchStore }) {
  const list = useTopic<TerminalList>('terminals')
  const now = useNow(30_000)
  const running = (list?.sessions ?? []).filter((session) => session.running)
  if (!running.length) return null
  return (
    <PageBlock title="Still running" count={running.length} about="Sessions of the app with no tile in this view.">
      <Rows label="Sessions still running" className="grid-cols-[minmax(0,1fr)_auto_auto_auto]">
        {running.map((session) => {
          const view = store.viewHolding(session.id)
          const turn = turnSeconds(session, now)
          const lamp = terminalLamp(session)
          const { name, about, folder } = namesOf(session)
          return (
            <Row
              key={session.id}
              lamp={<Lamp state={lamp.state} label={lamp.word} />}
              title={name}
              about={about === folder ? undefined : about}
              verb={view ? `Go to ${view.name}` : 'Show here'}
              onClick={() => store.showSession(session)}
            >
              <span title={session.folder ?? session.dir} className={`${FACT} max-w-44`}>
                {folder}
              </span>{' '}
              <span className={`${FACT} text-right`}>{turn === null ? '' : `${lamp.word} ${span(turn)}`}</span>
            </Row>
          )
        })}
      </Rows>
    </PageBlock>
  )
}

// FollowOne are the runs at work: a pick shows the view that follows that run, made when there is none.
function FollowOne({ store }: { store: WorkbenchStore }) {
  const runs = useRuns().value?.runs
  const views = store.terminalViews()
  const busy = (runs ?? []).filter((run) => runState(run) === 'running').sort((a, b) => (b.updated ?? 0) - (a.updated ?? 0))
  if (!busy.length) return null
  return (
    <PageBlock title="Follow a run" count={busy.length} about="A view of its own, with a tile for the session of each task at work. It keeps up with the run.">
      <Rows label="Runs at work" className="grid-cols-[minmax(0,1fr)_auto_auto_auto_auto]">
        {busy.map((run) => {
          const look = RUN_STATES[runState(run)]
          const title = runTitle(run)
          const tasks = countAtWork(run)
          return (
            <Row
              key={run.key}
              lamp={<Lamp state={look.lamp} label={look.word} />}
              title={title}
              verb={views.some((view) => view.follows === run.key) ? 'Go to its view' : 'Follow'}
              onClick={() => store.followRun(run.key, title)}
            >
              <Strip tasks={stripOf(run)} room={104} className="hidden @[640px]:inline-flex" />{' '}
              <span className={`${FACT} max-w-44`}>{repoName(repoOf(run))}</span>{' '}
              <span className={`${FACT} text-right`}>{tasks ? `${tasks} at work` : ''}</span>
            </Row>
          )
        })}
      </Rows>
    </PageBlock>
  )
}

// NothingAtWork is a view that follows a run while no task of it has a tile.
function NothingAtWork({ store, view, run }: { store: WorkbenchStore; view: TerminalViewDef; run: string }) {
  const live = useRun(run)
  const summary = useRuns().value?.runs.find((r) => r.key === run)
  const detail = live.value
  const title = summary ? runTitle(summary) : detail ? runTitle(detail) : view.name
  const busy = atWorkIn(detail?.tasks ?? []).length
  const ended = !!summary && endingOf(summary) !== null
  const hidden = view.hidden?.length ?? 0
  useMainKey(detail && (busy ? 'tasks' : 'run'))
  const [head, text] = !detail
    ? live.error
      ? ['This run cannot be read', 'It may have been cleaned up. The view stays until you delete it, in the menu beside its tab.']
      : ['Reading the run', title]
    : busy
      ? ['You closed its tiles', `${busy} ${busy === 1 ? 'task is' : 'tasks are'} at work in ${title}.`]
      : ended
        ? ['This run has ended', `Nothing is at work in ${title} any more. Every session is kept on the run’s page.`]
        : ['No task is at work', `The next task of ${title} that starts joins this view as a tile.`]
  return (
    <Empty className="h-full" data-slot="tiles-empty" aria-busy={!detail && !live.error ? true : undefined}>
      <EmptyIcon name="pulse" />
      <EmptyTitle>{head}</EmptyTitle>
      <EmptyDescription>{text}</EmptyDescription>
      <EmptyContent>
        {busy > 0 && (
          <Button data-main onClick={() => store.resetPage()}>
            Show the tasks at work
          </Button>
        )}
        {detail && (
          <Button data-main={!busy || undefined} variant={busy ? 'outline' : 'default'} onClick={() => store.openRun(run)}>
            Open the run
          </Button>
        )}
        {hidden > 0 && (
          <Button variant="outline" onClick={() => store.setHideEnded(view.id, false)}>
            Show {hidden} ended {hidden === 1 ? 'task' : 'tasks'}
          </Button>
        )}
      </EmptyContent>
    </Empty>
  )
}

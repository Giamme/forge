// Extensions (X7, #365): the extensions the app found, each with where it comes from and its state, and
// for the picked one its consent card, its switch, its settings, its problems and Remove. Nothing an
// extension asks for runs before the user accepts its card here; the card names every permission,
// each program by its full path and each action by its command line. Read-only mode changes nothing.
// In the new shell (Z17) the panel follows the address: #/extensions/manage lists them all with the one
// that waits for the user; #/extensions/manage/<extension> is that extension's page, with "Where it
// shows"; ?get=index and ?get=new open From the index and New extension.
import { useEffect, useId, useState, type ReactNode } from 'react'
import { Lamp, type LampState } from '@/components/forge/lamp'
import { Icon, type IconName } from '@/components/icons'
import {
  AlertDialog,
  AlertDialogBody,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Empty, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import { api, RequestError } from '@/lib/api'
import { copyText } from '@/lib/clipboard'
import { cardDiff, cardLines, type CardLine } from '@/lib/extension-card'
import { useContributionProblems } from '@/lib/extension-contributions'
import { buildingSession, buildPrompt, problemsLine, startDraft, typeInto, type Template } from '@/lib/extension-drafts'
import { askSecret, saveSecret } from '@/lib/extension-prompts'
import { HIDDEN_KEY, isHidden, isHiddenPieces, piece, withPiece } from '@/lib/extension-hidden'
import {
  extensionBySlug,
  manageAddress,
  refreshExtensions,
  roleOf,
  setTriggerAuto,
  useExtensions,
  type Extension,
  type ExtensionProblem,
  type ExtensionSource,
  type ExtensionState,
  type ExtensionIndex,
  type ExtensionUpdate,
  type IndexEntry,
  type FiredRecord,
  type ManifestPiece,
  type ManifestSetting,
  type TriggerInfo,
} from '@/lib/extensions'
import { openHarness, useHarnesses } from '@/lib/harnesses'
import { useKept } from '@/lib/kept'
import { useAppStatus, useTopic } from '@/lib/live'
import { usePref } from '@/lib/prefs'
import { showTerminal, type TerminalInfo, type TerminalList } from '@/lib/terminals'
import { ago, useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { useAddress, useCommands, useWorkbench } from '@/workbench/context'
import { regionOf } from '@/workbench/pages'
import { extensionPanelId, registry, useApps, usePanels } from '@/workbench/registry'
import slots from '@/workbench/slots.json'
import { ExtensionCalls } from './extension-calls'
import { ExtensionModels, UnusedModels } from './extension-models'
import { Copy, Foot, Say } from './library-parts'

const STATES: Record<ExtensionState, { lamp: LampState; word: string }> = {
  on: { lamp: 'green', word: 'on' },
  off: { lamp: 'off', word: 'off' },
  consent: { lamp: 'hollow-red', word: 'waits for your OK' },
  changed: { lamp: 'hollow-red', word: 'asks for something new' },
  problems: { lamp: 'red', word: 'has problems' },
}

const GROUPS: { source: ExtensionSource; title: string }[] = [
  { source: 'dev', title: 'Being written' },
  { source: 'user', title: 'Yours' },
  { source: 'project', title: 'This project’s (.forge/extensions)' },
  { source: 'built-in', title: 'Built in' },
]

const TRUST: Record<Extension['trust'], string> = {
  'built-in': 'built in',
  index: 'from the index',
  folder: 'from a folder',
}

// The extension that waits for the user comes first; then the one listed first.
function firstPick(list: Extension[]): string {
  return (list.find((e) => e.state === 'consent' || e.state === 'changed') ?? list[0])?.key ?? ''
}

export default function ExtensionsPanel() {
  const store = useWorkbench()
  const list = useExtensions()
  const status = useAppStatus()
  const readOnly = !!status?.read_only
  const extensions = list?.extensions ?? []
  // The address names the extension shown, and what Get more opens.
  const address = useAddress()
  const manage = address.path[0] === 'extensions' && address.path[1] === 'manage'
  const slug = manage ? address.path[2] : undefined
  const making = manage && address.query.get === 'new'
  const browsing = manage && address.query.get === 'index'
  const [picked, setPicked] = useState('')
  const terminals = useTopic<TerminalList>('terminals')?.sessions
  const named = slug ? extensionBySlug(extensions, slug) : undefined
  const current = slug ? named : (extensions.find((e) => e.key === picked) ?? extensions.find((e) => e.key === firstPick(extensions)))
  const here = slug ? `#/extensions/manage/${encodeURIComponent(slug)}` : '#/extensions/manage'
  const close = () => store.go(here, { replace: true })

  if (!list) return <Say busy>Reading the extensions.</Say>
  return (
    <div data-slot="extensions" className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 overflow-auto">
        {making && (
          <NewExtension
            onClose={close}
            onStarted={setPicked}
          />
        )}
        {browsing && (
          <IndexBrowser
            readOnly={readOnly}
            onClose={close}
            onInstalled={(key) => {
              setPicked(key)
              store.go('#/extensions/manage', { replace: true })
            }}
          />
        )}
        {slug ? (
          named ? (
            <Detail key={named.key} extension={named} readOnly={readOnly} project={list.project ?? ''} building={buildingSession(terminals, named.dir)} page />
          ) : (
            <Say>
              No extension is named <span className="mono-meta text-ink">{slug}</span> here. <a href="#/extensions/manage">All extensions</a>
            </Say>
          )
        ) : extensions.length === 0 ? (
          <Empty>
            <EmptyIcon name="blocks" />
            <EmptyTitle>No extensions yet</EmptyTitle>
            <EmptyDescription>
              An extension is a folder of web files with a forge-extension.json. <code className="mono-meta">forge dash ext new NAME</code> writes one to start
              from, and <code className="mono-meta">forge dash ext add DIR</code> puts one in the extensions folder.
            </EmptyDescription>
          </Empty>
        ) : (
          <>
            <nav aria-label="Extensions">
              {GROUPS.map(({ source, title }) => {
                const here = extensions.filter((e) => e.source === source)
                if (!here.length) return null
                return (
                  <section key={source} aria-label={title}>
                    <h3 className="m-0 px-3 pt-2.5 pb-1 label-small text-muted-foreground">{title}</h3>
                    <ul className="m-0 list-none p-0">
                      {here.map((e) => (
                        <li key={e.key}>
                          <Row extension={e} current={e.key === current?.key} onPick={() => store.go(manageAddress(e, extensions))} />
                        </li>
                      ))}
                    </ul>
                  </section>
                )
              })}
            </nav>
            {current && <Detail key={current.key} extension={current} readOnly={readOnly} project={list.project ?? ''} building={buildingSession(terminals, current.dir)} />}
            <UnusedModels readOnly={readOnly} />
          </>
        )}
      </div>
      <Foot>
        <Button
          variant="outline"
          size="sm"
          disabled={readOnly || making}
          title={readOnly ? 'The app is read-only: it starts no extension.' : undefined}
          onClick={() => store.go(`${here}?get=new`)}
        >
          New extension…
        </Button>
        <Button variant="outline" size="sm" disabled={browsing} onClick={() => store.go(`${here}?get=index`)}>
          From the index…
        </Button>
        <span className="min-w-0 flex-1 truncate" title={list.dir}>
          {list.dir}
        </span>
        <code>forge dash ext new NAME</code>
        <Copy command="forge dash ext new NAME" title="Make one">
          Copy
        </Copy>
      </Foot>
    </div>
  )
}

function Row({ extension: e, current, onPick }: { extension: Extension; current: boolean; onPick: () => void }) {
  const state = STATES[e.state]
  const meta = [e.id || e.key, e.version, trustOf(e)].filter(Boolean).join(' · ')
  return (
    <button
      type="button"
      aria-current={current || undefined}
      onClick={onPick}
      className={cn('flex w-full flex-col gap-0.5 border-b border-rule px-3 py-2 text-left', current && 'bg-module-2 shadow-[inset_0_0_0_1px_var(--fd-rule-2)]')}
    >
      <span className="flex min-w-0 items-center gap-2">
        <Lamp state={state.lamp} decorative />
        <span className="truncate font-semibold text-ink-strong">{e.name}</span>
        <span className="ml-auto flex-none mono-meta text-muted-foreground">{state.word}</span>
      </span>
      <span className="truncate pl-[17px] mono-meta text-muted-foreground">{meta}</span>
    </button>
  )
}

// change posts one change of the extension and reads the list again.
async function change(path: string, body: unknown): Promise<void> {
  await api.post(path, body)
  refreshExtensions()
}

function message(error: unknown): string {
  return error instanceof RequestError || error instanceof Error ? error.message : String(error)
}

function Detail({ extension: e, readOnly, project, building, page = false }: { extension: Extension; readOnly: boolean; project: string; building?: TerminalInfo; page?: boolean }) {
  const commands = useCommands()
  const store = useWorkbench()
  const app = useApps().find((a) => a.key === e.key)
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)
  const [removing, setRemoving] = useState(false)
  const scope = e.source === 'project' ? e.project ?? project : ''
  const run = async (path: string, body: unknown) => {
    setBusy(true)
    setFailure('')
    try {
      await change(path, body)
    } catch (error) {
      setFailure(message(error))
    } finally {
      setBusy(false)
    }
  }
  const off = readOnly ? 'The app is read-only: turn read-only off in Settings to change extensions.' : undefined
  const headingId = useId()

  return (
    <section aria-labelledby={headingId} data-slot="extension-detail" className={cn('flex flex-col gap-4 px-3 py-3', !page && 'border-t border-rule-2')}>
      <header className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id={headingId} className="m-0 text-panel text-ink-strong">
            {e.name}
          </h2>
          {e.version && <Badge>{e.version}</Badge>}
          <Badge variant="label">{trustOf(e)}</Badge>
        </div>
        {e.about && <p className="m-0 text-body text-ink-2">{e.about}</p>}
        {e.dir && <p className="m-0 break-all mono-meta text-muted-foreground">{e.dir}</p>}
        {e.origin && <Origin extension={e} off={off} />}
        {building && (
          <p className="m-0 flex flex-wrap items-center gap-2 text-body text-ink-2">
            <Lamp state="amber" decorative />
            <span>
              Being built in <span className="mono-meta text-ink">{building.title}</span>. Its panels reload on each save.
            </span>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                commands.openPanelBeside('terminals')
                showTerminal(building.id)
              }}
            >
              Show the terminal
            </Button>
          </p>
        )}
      </header>

      {e.state === 'consent' && (
        <Card title={`${e.name} asks to`} lines={cardLines(e.asks, e.programs, e.unsure, e.manifest?.panels)} empty="It asks for nothing: it shows its panels and nothing else.">
          <p className="m-0 text-body text-muted-foreground">Nothing of it runs until you allow it. You can turn it off or remove it at any time.</p>
          <div>
            <Button disabled={busy || !!off} title={off} onClick={() => run('/app/extensions/allow', { key: e.key, project: scope, digest: e.digest })}>
              Allow and turn on
            </Button>
          </div>
        </Card>
      )}
      {e.state === 'changed' && (
        <Card title={`${e.name} now asks for something else`} lines={cardDiff(e.allowed, e.asks, e.programs, e.unsure, e.manifest?.panels)}>
          <p className="m-0 text-body text-muted-foreground">It stays off until you allow the change.</p>
          <div>
            <Button disabled={busy || !!off} title={off} onClick={() => run('/app/extensions/allow', { key: e.key, project: scope, digest: e.digest })}>
              Allow the change
            </Button>
          </div>
        </Card>
      )}
      {(e.state === 'on' || e.state === 'off') && (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <Lamp state={STATES[e.state].lamp} decorative />
            <span className="text-body text-ink">
              {e.state !== 'on'
                ? 'It is off: nothing of it runs.'
                : app
                  ? 'It is on, as an app of its own.'
                  : 'It is on: its panels are in the palette and the Extensions sidebar.'}
            </span>
            {app && (
              <Button size="sm" onClick={() => store.goApp(app.extension)}>
                <Icon name={app.icon} size={14} />
                Open {app.title}
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              disabled={busy || !!off}
              title={off}
              onClick={() => run(e.state === 'on' ? '/app/extensions/disable' : '/app/extensions/enable', { key: e.key, project: scope })}
            >
              {e.state === 'on' ? 'Turn off' : 'Turn on'}
            </Button>
          </div>
          {e.state === 'on' && !app && (e.manifest?.panels ?? []).length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {(e.manifest?.panels ?? []).map((p) => (
                <Button key={p.id} variant="outline" size="sm" onClick={() => commands.openPanelBeside(extensionPanelId(e.id, p.id))}>
                  Open {p.title}
                </Button>
              ))}
            </div>
          )}
          {e.files_changed && <p className="m-0 text-body text-muted-foreground">Its files changed since you allowed it; what it asks for is the same.</p>}
          <details>
            <summary className="cursor-pointer label-small text-muted-foreground">What you allowed</summary>
            <Lines lines={cardLines(e.asks, e.programs, e.unsure, e.manifest?.panels)} empty="Nothing: it shows its panels and nothing else." />
          </details>
        </div>
      )}
      {e.state === 'problems' && <p className="m-0 text-body text-alert-ink">It has problems, so it cannot run. Fix them in its folder; the app reads it again on its own.</p>}
      {failure && (
        <p role="alert" className="m-0 text-body text-alert-ink">
          {failure}
        </p>
      )}

      {(e.state === 'on' || e.state === 'off') && <ExtensionModels extension={e} off={off} />}

      {page && <WhereItShows extension={e} />}

      {page && e.state === 'on' && <ExtensionCalls extension={e} />}

      {(e.state === 'on' || e.state === 'off') && Object.keys(e.manifest?.settings ?? {}).length > 0 && (
        // Keyed by the values in effect: saved here or elsewhere, the form shows them.
        <Settings key={JSON.stringify(e.settings ?? {})} extension={e} scope={scope} off={off} />
      )}

      {(e.state === 'on' || e.state === 'off') && Object.keys(e.manifest?.secrets ?? {}).length > 0 && <Secrets extension={e} scope={scope} off={off} />}

      {(e.state === 'on' || e.state === 'off') && (e.triggers ?? []).length > 0 && <Triggers extension={e} project={project} off={off} />}

      <Problems extension={e} building={building} readOnly={readOnly} />

      {(e.source === 'user' || e.draft) && (
        <div>
          <Button variant="destructive" size="sm" disabled={busy || !!off} title={off} onClick={() => setRemoving(true)}>
            Remove…
          </Button>
          <AlertDialog open={removing} onOpenChange={setRemoving}>
            <AlertDialogContent className="w-[min(460px,calc(100vw-32px))]">
              <AlertDialogBody>
                <AlertDialogTitle>Remove {e.name}?</AlertDialogTitle>
                <AlertDialogDescription>
                  {e.draft
                    ? 'Its folder is deleted, with everything the AI wrote there, and so is your OK.'
                    : 'Its folder is deleted, and so are your OK and the secrets you typed for it: added again, it asks again. What it stored for itself stays in the app’s state folder.'}
                </AlertDialogDescription>
                {e.dir && <code className="break-all mono-meta text-ink-2">{e.dir}</code>}
              </AlertDialogBody>
              <AlertDialogFooter>
                <Button
                  variant="destructive"
                  onClick={() => {
                    setRemoving(false)
                    void run('/app/extensions/remove', { key: e.key })
                  }}
                >
                  Remove
                </Button>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      )}
    </section>
  )
}

// A piece of an extension, as "Where it shows" lists it.
interface Piece {
  name: string // its name among the hidden pieces
  where: string
  what: string
  slot: string
}

const WHERE: Record<ReturnType<typeof regionOf>, { where: string; slot: string }> = {
  main: { where: 'Its own page', slot: 'page' },
  detail: { where: 'The detail pane', slot: 'detail' },
  drawer: { where: 'The drawer', slot: 'drawer' },
  sidebar: { where: 'The Extensions sidebar', slot: 'sidebar' },
}

// SLOTS says where each slot of the app's own panels is, in words.
const SLOTS = new Map(slots.map((s) => [s.name, s.where]))
const KIND_WORDS: Record<ManifestPiece['kind'], string> = { key: 'Key', menu: 'Menu entry', mark: 'Mark', section: 'Section', provider: 'Attach from' }

// piecesOf is every piece an extension adds to the app: its app's tile on the bar, its panels, its chats, what
// it puts in the app's own panels, its commands and its workspaces.
function piecesOf(e: Extension): Piece[] {
  const m = e.manifest
  if (!m) return []
  const tile: Piece[] = m.app ? [{ name: piece.bar, where: 'The bar', slot: 'bar', what: `Tile: ${m.app.title ?? e.name}` }] : []
  const panels = (m.panels ?? []).map((p): Piece => {
    const region = m.app?.detail?.includes(p.id) ? 'detail' : m.app?.drawer?.includes(p.id) ? 'drawer' : regionOf(roleOf(p))
    if (region === 'main' && p.scope) return { name: piece.panel(p.id), where: p.scope === 'project' ? 'A project page' : 'A run page', slot: `${p.scope}.tabs`, what: `Tab: ${p.title}` }
    return { name: piece.panel(p.id), ...WHERE[region], what: `${region === 'main' ? (p.id === m.app?.open ? 'App' : 'Tab') : 'Panel'}: ${p.title}` }
  })
  const chats = (m.chats ?? []).map((c): Piece => ({ name: piece.panel(c.id), ...WHERE[m.app?.drawer?.includes(c.id) ? 'drawer' : 'detail'], what: `Chat: ${c.title}` }))
  const inside = (m.pieces ?? []).map((p): Piece => ({ name: piece.piece(p.id), where: SLOTS.get(p.slot) ?? p.slot, slot: p.slot, what: `${KIND_WORDS[p.kind]}: ${p.title}` }))
  const commands = (m.commands ?? []).map((c): Piece => ({ name: piece.command(c.id), where: 'The palette', slot: 'command', what: `Command: ${c.title}${c.keys ? ` (${c.keys})` : ''}` }))
  const workspaces = (m.layouts ?? []).map((path, i): Piece => ({
    name: piece.workspace(path),
    where: 'Workspaces',
    slot: 'workspace',
    what: `Workspace: ${registry.layout(`x-${e.id}-${i + 1}`)?.name ?? path}`,
  }))
  return [...tile, ...panels, ...chats, ...inside, ...commands, ...workspaces]
}

// WhereItShows lists each piece the extension adds, where it shows, and a switch that hides that
// piece only: the user's view of the app, so it works in read-only mode too.
function WhereItShows({ extension: e }: { extension: Extension }) {
  usePanels() // a workspace's name arrives once its file is read
  const [hidden, setHidden] = usePref(HIDDEN_KEY, {}, isHiddenPieces)
  const id = useId()
  const pieces = piecesOf(e)
  if (!pieces.length) return null
  const places = new Set(pieces.map((p) => p.where)).size
  return (
    <section aria-labelledby={id} data-slot="where-it-shows" className="flex flex-col gap-2">
      <h3 id={id} className="m-0 flex items-baseline gap-2 text-body font-semibold text-ink-strong">
        Where it shows
        <span className="mono-meta font-normal text-muted-foreground">
          {pieces.length} {pieces.length === 1 ? 'piece' : 'pieces'} in {places} {places === 1 ? 'place' : 'places'}
        </span>
      </h3>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[480px] border-collapse text-left text-body">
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
            {pieces.map((p) => {
              const shown = !isHidden(e.id, p.name, hidden)
              return (
                <tr key={p.name} className="border-b border-rule">
                  <td className="py-1.5 pr-3 font-semibold text-ink-strong">{p.where}</td>
                  <td className="py-1.5 pr-3 text-ink-2">{p.what}</td>
                  <td className="py-1.5 pr-3 mono-meta text-muted-foreground">{p.slot}</td>
                  <td className="py-1.5">
                    <label className="flex items-center gap-2 mono-meta text-ink-2">
                      <input
                        type="checkbox"
                        aria-label={`Show ${p.what}`}
                        checked={shown}
                        onChange={(event) => setHidden(withPiece(hidden, e.id, p.name, event.target.checked))}
                        className="accent-[var(--fd-route)]"
                      />
                      {shown ? 'shown' : 'hidden'}
                    </label>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="m-0 text-body text-muted-foreground">Turning a row off hides that piece only. An extension never replaces, hides or reorders a part of Forge.</p>
    </section>
  )
}

// trustOf is the mark a row and its detail show: one added from a repository says so.
const trustOf = (e: Extension) => (e.trust === 'folder' && e.origin ? 'from a repository' : TRUST[e.trust])

// IndexBrowser lists the index of known extensions (Giamme/forge-skills): what each asks for, as the
// index read it from its manifest, and Install, which fetches the pinned commit. The extension is then
// off until its own card, read from the files installed, is accepted.
function IndexBrowser({ readOnly, onClose, onInstalled }: { readOnly: boolean; onClose: () => void; onInstalled: (key: string) => void }) {
  const headingId = useId()
  const [index, setIndex] = useState<ExtensionIndex | null>(null)
  const [state, setState] = useState<{ busy?: string; error?: string }>({ busy: 'read' })
  const read = async () => {
    setState({ busy: 'read' })
    try {
      setIndex(await api.get<ExtensionIndex>('/app/extensions/index?refresh=1'))
      setState({})
    } catch (error) {
      setState({ error: message(error) })
    }
  }
  useEffect(() => {
    let live = true
    api.get<ExtensionIndex>('/app/extensions/index').then(
      (found) => {
        if (!live) return
        setIndex(found)
        setState({})
      },
      (error: unknown) => live && setState({ error: message(error) }),
    )
    return () => {
      live = false
    }
  }, [])
  const install = async (entry: IndexEntry) => {
    setState({ busy: entry.id })
    try {
      const e = await api.post<Extension>('/app/extensions/install', { id: entry.id })
      refreshExtensions()
      onInstalled(e.key)
    } catch (error) {
      setState({ error: message(error) })
    }
  }
  const off = readOnly ? 'The app is read-only: it installs no extension.' : undefined
  return (
    <section aria-labelledby={headingId} data-slot="extension-index" className="flex flex-col gap-3 border-b border-rule-2 px-3 py-3">
      <header className="flex flex-wrap items-center gap-2">
        <h2 id={headingId} className="m-0 text-panel text-ink-strong">
          From the index
        </h2>
        <span className="min-w-0 flex-1 truncate mono-meta text-muted-foreground" title={index?.url}>
          {index?.url}
        </span>
        <Button size="sm" variant="ghost" disabled={!!state.busy} onClick={() => void read()}>
          Read it again
        </Button>
        <Button size="sm" variant="ghost" onClick={onClose}>
          Close
        </Button>
      </header>
      {state.busy === 'read' && <p className="m-0 text-body text-ink-2">Reading the index.</p>}
      {index?.note && <p className="m-0 text-body text-ink-2">The index could not be read now ({index.note}); this is the copy kept from earlier.</p>}
      {state.error && (
        <p role="alert" className="m-0 text-body text-destructive">
          {state.error}
        </p>
      )}
      {index && index.extensions.length === 0 && <p className="m-0 text-body text-ink-2">The index lists no extension yet.</p>}
      {index && index.extensions.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {index.extensions.map((entry) => (
            <li key={entry.id} className="flex flex-col gap-1.5 rounded-(--fd-radius-plate) border border-rule-2 bg-module-2 px-3 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-ink-strong">{entry.name || entry.id}</span>
                {entry.version && <Badge>{entry.version}</Badge>}
                <span className="mono-meta text-muted-foreground">
                  {entry.repo}
                  {entry.path && entry.path !== '.' ? `/${entry.path}` : ''} at {short(entry.commit)}
                  {entry.license ? ` · ${entry.license}` : ''}
                </span>
                <span className="ml-auto" />
                {entry.current ? (
                  <span className="mono-meta text-muted-foreground">installed</span>
                ) : entry.installed ? (
                  <span className="mono-meta text-muted-foreground">installed, another commit</span>
                ) : (
                  <Button size="sm" disabled={!!state.busy || !!off} title={off} onClick={() => void install(entry)}>
                    {state.busy === entry.id ? 'Installing…' : 'Install…'}
                  </Button>
                )}
              </div>
              {entry.about && <p className="m-0 text-body text-ink-2">{entry.about}</p>}
              <ul aria-label={`What ${entry.name || entry.id} asks for`} className="m-0 flex list-disc flex-col gap-0.5 pl-5 text-body text-ink-2">
                {cardLines({ permissions: entry.permissions ?? {} }).map((line) => (
                  <li key={line.key}>{line.text}</li>
                ))}
                {(entry.changes ?? []).length > 0 && <li>Asks you first, with its exact command, before: {(entry.changes ?? []).join(', ')}</li>}
                {cardLines({ permissions: entry.permissions ?? {} }).length === 0 && !(entry.changes ?? []).length && <li>Nothing: it shows its panels and nothing else</li>}
              </ul>
            </li>
          ))}
        </ul>
      )}
      <p className="m-0 text-body text-muted-foreground">An install fetches the commit the index pins. Nothing of it runs until you accept its own card.</p>
    </section>
  )
}

const short = (commit: string) => commit.slice(0, 7)

// Origin names the repository and commit an extension came from, and looks for a newer commit of its
// ref. Putting one in is the user's click; one that asks for more is off until its card is accepted.
function Origin({ extension: e, off }: { extension: Extension; off?: string }) {
  const origin = e.origin!
  const [found, setFound] = useState<ExtensionUpdate | null>(null)
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState('')
  const post = async (check: boolean) => {
    setBusy(true)
    setSaid('')
    try {
      const result = await api.post<ExtensionUpdate>('/app/extensions/update', { key: e.key, check })
      if (check) {
        setFound(result)
        const followed = origin.index ? 'the index' : origin.ref && !/^[0-9a-f]{40}$/.test(origin.ref) ? origin.ref : origin.ref ? 'its pinned commit' : 'its default branch'
        setSaid(result.to === result.from ? `Up to date: ${followed} is still at ${short(result.to)}.` : '')
      } else {
        setFound(null)
        setSaid(`Updated to ${short(result.to)}.`)
        refreshExtensions()
      }
    } catch (error) {
      setSaid(message(error))
    } finally {
      setBusy(false)
    }
  }
  const newer = found && found.to !== found.from ? found : null
  return (
    <div data-slot="extension-origin" className="flex flex-col gap-1">
      <p className="m-0 text-body text-ink-2">
        From <span className="mono-meta text-ink break-all">{origin.repo}{origin.path ? `/${origin.path}` : ''}</span>
        {origin.ref && !/^[0-9a-f]{40}$/.test(origin.ref) ? <> at <span className="mono-meta text-ink">{origin.ref}</span></> : null}
        {origin.index ? ', as the index pins it' : ''}, commit{' '}
        <span className="mono-meta text-ink" title={origin.commit}>
          {short(origin.commit)}
        </span>
        .
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {newer ? (
          <Button size="sm" disabled={busy || !!off} title={off} onClick={() => void post(false)}>
            Update to {short(newer.to)}
          </Button>
        ) : (
          <Button size="sm" variant="outline" disabled={busy || !!off} title={off} onClick={() => void post(true)}>
            Look for an update
          </Button>
        )}
        {newer && <span className="text-body text-ink-2">A newer commit is there. If it asks for more than now, it stays off until you accept the difference.</span>}
        {said && (
          <span role="status" className="text-body text-ink-2">
            {said}
          </span>
        )}
      </div>
    </div>
  )
}

function Card({ title, lines, empty, children }: { title: string; lines: CardLine[]; empty?: string; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} data-slot="consent-card" className="flex flex-col gap-3 rounded-(--fd-radius-plate) border border-rule-2 bg-module-2 px-3 py-3">
      <h3 id={id} className="m-0 text-item text-ink-strong">
        {title}
      </h3>
      <Lines lines={lines} empty={empty} />
      {children}
    </section>
  )
}

const TONES: Record<NonNullable<CardLine['tone']>, string> = { reads: 'reads', changes: 'changes something', destructive: 'deletes something' }

function Lines({ lines, empty }: { lines: CardLine[]; empty?: string }) {
  if (!lines.length) return <p className="m-0 text-body text-muted-foreground">{empty}</p>
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0">
      {lines.map((line) => (
        <li key={`${line.key}:${line.change ?? ''}`} data-kind={line.kind} className={cn('flex flex-col gap-1', line.change === 'gone' && 'opacity-70')}>
          <span className="flex flex-wrap items-center gap-2 text-body text-ink">
            {line.change === 'new' && <Badge variant="warn">new</Badge>}
            {line.change === 'gone' && <Badge variant="label">no longer</Badge>}
            <span className={cn(line.change === 'gone' && 'line-through')}>{line.text}</span>
            {line.tone && line.tone !== 'reads' && <Badge variant="warn">{TONES[line.tone]}</Badge>}
          </span>
          {line.code && <code className="block rounded-(--fd-radius-key) bg-well px-2 py-1 mono-meta wrap-anywhere whitespace-pre-wrap text-ink-2">{line.code}</code>}
        </li>
      ))}
    </ul>
  )
}

// valueOf is the form's text for a setting's value.
function valueOf(setting: ManifestSetting, value: unknown): string | boolean {
  if (setting.type === 'switch') return value === true
  return value === undefined || value === null ? '' : String(value)
}

function Settings({ extension: e, scope, off }: { extension: Extension; scope: string; off?: string }) {
  const settings = Object.entries(e.manifest?.settings ?? {})
  const current = () => Object.fromEntries(settings.map(([name, s]) => [name, valueOf(s, e.settings?.[name] ?? s.default)]))
  const [form, setForm] = useState<Record<string, string | boolean>>(current)
  const [state, setState] = useState<{ busy?: boolean; error?: string; saved?: boolean }>({})
  const id = useId()
  const save = async () => {
    const values: Record<string, unknown> = {}
    for (const [name, s] of settings) {
      const v = form[name]
      if (s.type === 'switch') values[name] = v === true
      else if (s.type === 'number') {
        if (v === '') continue
        values[name] = Number(v)
      } else values[name] = v
    }
    setState({ busy: true })
    try {
      await change('/app/extensions/settings', { key: e.key, project: scope, values })
      setState({ saved: true })
    } catch (error) {
      setState({ error: message(error) })
    }
  }
  return (
    <form
      aria-labelledby={id}
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault()
        void save()
      }}
    >
      <h3 id={id} className="m-0 label-small text-muted-foreground">
        Settings
      </h3>
      {settings.map(([name, s]) => {
        const field = `${id}-${name}`
        const value = form[name]
        const set = (next: string | boolean) => {
          setForm((f) => ({ ...f, [name]: next }))
          setState({})
        }
        return (
          <Field key={name} orientation={s.type === 'switch' ? 'horizontal' : 'vertical'}>
            {s.type === 'switch' ? (
              <>
                <input id={field} type="checkbox" checked={value === true} onChange={(event) => set(event.target.checked)} className="size-4 accent-(--fd-route)" />
                <FieldLabel htmlFor={field}>{s.title}</FieldLabel>
              </>
            ) : (
              <>
                <FieldLabel htmlFor={field}>{s.title}</FieldLabel>
                {s.type === 'choice' ? (
                  <NativeSelect id={field} size="sm" value={String(value)} onChange={(event) => set(event.target.value)}>
                    {(s.options ?? []).map((o) => (
                      <NativeSelectOption key={o} value={o}>
                        {o}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                ) : (
                  <Input
                    id={field}
                    type={s.type === 'number' ? 'number' : 'text'}
                    min={s.min}
                    max={s.max}
                    value={String(value)}
                    onChange={(event) => set(event.target.value)}
                    className="max-w-80"
                  />
                )}
              </>
            )}
            {s.help && <FieldDescription>{s.help}</FieldDescription>}
          </Field>
        )
      })}
      <FieldError>{state.error}</FieldError>
      <div className="flex items-center gap-3">
        <Button type="submit" variant="outline" size="sm" disabled={state.busy || !!off} title={off}>
          Save settings
        </Button>
        {state.saved && (
          <span role="status" className="mono-meta text-muted-foreground">
            Saved
          </span>
        )}
      </div>
    </form>
  )
}

function problemText(p: ExtensionProblem): string {
  const at = [p.file, p.field, p.line ? `line ${p.line}` : ''].filter(Boolean).join(' ')
  return `${at}: ${p.problem}${p.fix ? ` (${p.fix})` : ''}`
}

function Problems({ extension: e, building, readOnly }: { extension: Extension; building?: TerminalInfo; readOnly: boolean }) {
  const id = useId()
  const commands = useCommands()
  const [sent, setSent] = useState<{ ok?: boolean; error?: string }>({})
  const now = useNow(60_000)
  const found = e.problems ?? []
  const refused = e.runtime ?? []
  const given = useContributionProblems(e.key)
  // What it asks the app for and does not get: it runs without them.
  const notGiven = [
    ...given.keys.map((k) => ({ at: `keys ${k.keys}`, problem: `${k.command}: ${k.problem}` })),
    ...given.layouts.map((l) => ({ at: 'layouts', problem: l })),
  ]
  if (!found.length && !refused.length && !notGiven.length) return null
  const text = [...[...found, ...refused].map(problemText), ...notGiven.map((n) => `${n.at}: ${n.problem}`)].join('\n')
  // Send to the AI: the problems typed into the session building it, for the user to send.
  const send = async () => {
    if (!building) return
    setSent({})
    try {
      await typeInto(building.id, problemsLine(e, notGiven.map((n) => `${n.at}: ${n.problem}`)))
      setSent({ ok: true })
      commands.openPanelBeside('terminals')
      showTerminal(building.id)
    } catch (error) {
      setSent({ error: message(error) })
    }
  }
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <h3 id={id} className="m-0 label-small text-muted-foreground">
          Problems
        </h3>
        <span className="ml-auto flex items-center gap-2">
          {building && (
            <Button size="sm" variant="outline" disabled={readOnly} title={`Types them into ${building.title}; you send them`} onClick={() => void send()}>
              Send to the AI
            </Button>
          )}
          <Copy command={text} title="The problems, for an AI">
            Copy for an AI
          </Copy>
        </span>
      </div>
      {sent.ok && (
        <p role="status" className="m-0 text-body text-muted-foreground">
          Typed into {building?.title}: press Enter there to send them.
        </p>
      )}
      {sent.error && (
        <p role="alert" className="m-0 text-body text-alert-ink">
          {sent.error}
        </p>
      )}
      <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
        {found.map((p, i) => (
          <li key={`f${i}`} className="flex gap-2 text-body text-ink">
            <Lamp state="red" decorative className="mt-1.5" />
            <span>
              <span className="mono-meta text-ink-2">{[p.file, p.field, p.line ? `line ${p.line}` : ''].filter(Boolean).join(' ')}</span> {p.problem}
              {p.fix && <span className="block text-muted-foreground">{p.fix}</span>}
            </span>
          </li>
        ))}
        {refused.map((p, i) => (
          <li key={`r${i}`} className="flex gap-2 text-body text-ink">
            <Lamp state="hollow-amber" decorative className="mt-1.5" />
            <span>
              <span className="mono-meta text-ink-2">{p.method}</span> {p.problem}
              <span className="mono-meta text-muted-foreground">
                {' '}
                · {p.count === 1 ? 'once' : `${p.count} times`}
                {p.at ? `, last ${ago(now - p.at)}` : ''}
              </span>
              {p.fix && <span className="block text-muted-foreground">{p.fix}</span>}
            </span>
          </li>
        ))}
        {notGiven.map((n, i) => (
          <li key={`n${i}`} className="flex gap-2 text-body text-ink">
            <Lamp state="hollow-amber" decorative className="mt-1.5" />
            <span>
              <span className="mono-meta text-ink-2">{n.at}</span> {n.problem}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

// Secrets: what the extension may send, each typed in the app's own box and kept by the app; the
// extension and this list see only whether one is set.
function Secrets({ extension: e, scope, off }: { extension: Extension; scope: string; off?: string }) {
  const id = useId()
  const [failure, setFailure] = useState('')
  const secrets = Object.entries(e.manifest?.secrets ?? {}).sort(([a], [b]) => a.localeCompare(b))
  const forget = async (name: string) => {
    setFailure('')
    try {
      await saveSecret(e.key, scope, name, '')
      refreshExtensions()
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error))
    }
  }
  return (
    <section aria-labelledby={id} data-slot="extension-secrets" className="flex flex-col gap-2">
      <h3 id={id} className="m-0 label-small text-muted-foreground">
        Secrets
      </h3>
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {secrets.map(([name, secret]) => {
          const set = !!e.secrets_set?.includes(name)
          return (
            <li key={name} className="flex flex-wrap items-center gap-2">
              <Lamp state={set ? 'green' : 'off'} decorative />
              <span className="text-body text-ink">{secret.title}</span>
              <span className="text-body text-muted-foreground">
                {set ? 'kept' : 'not set'} · sent in {secret.header} to {secret.hosts.join(', ')}
              </span>
              <span className="ml-auto flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!!off}
                  title={off}
                  onClick={() =>
                    void askSecret({ extension: e.name, key: e.key, project: scope, name, title: secret.title, header: secret.header, hosts: secret.hosts, set })
                  }
                >
                  {set ? 'Change…' : 'Type in…'}
                </Button>
                {set && (
                  <Button variant="ghost" size="sm" disabled={!!off} title={off} onClick={() => void forget(name)}>
                    Forget
                  </Button>
                )}
              </span>
            </li>
          )
        })}
      </ul>
      {failure && (
        <p role="alert" className="m-0 text-body text-alert-ink">
          {failure}
        </p>
      )}
    </section>
  )
}

// What a firing did, in words.
const OUTCOMES: Record<FiredRecord['outcome'], { lamp: LampState; word: string }> = {
  ran: { lamp: 'green', word: 'ran' },
  offered: { lamp: 'hollow-amber', word: 'offered in the bell' },
  missed: { lamp: 'off', word: 'missed' },
  limited: { lamp: 'amber', word: 'held back' },
  'read-only': { lamp: 'off', word: 'not run: read-only' },
  refused: { lamp: 'red', word: 'refused' },
  failed: { lamp: 'red', word: 'failed' },
}

function whenText(t: TriggerInfo): string {
  const when = Object.entries(t.when ?? {}).map(([k, v]) => `${k} ${v}`)
  return when.length ? `${t.event}, ${when.join(', ')}` : t.event
}

// Triggers lists what the extension does on run events (manifest on), with no panel open, and what its
// triggers did lately. A trigger whose action changes something offers it in the bell; its switch lets
// it run without asking, in the picked project only. Only this switch turns that on.
function Triggers({ extension: e, project, off }: { extension: Extension; project: string; off?: string }) {
  const id = useId()
  const now = useNow(30_000)
  const [failure, setFailure] = useState('')
  const flip = async (t: TriggerInfo, on: boolean) => {
    setFailure('')
    try {
      await setTriggerAuto(e.key, project, t.index, on)
    } catch (error) {
      setFailure(message(error))
    }
  }
  const noSwitch = off ?? (e.state !== 'on' ? 'Turn it on first.' : !project ? 'Pick a project: the switch is for one project.' : undefined)
  const fired = (e.fired ?? []).slice(0, 10)
  return (
    <section aria-labelledby={id} data-slot="extension-triggers" className="flex flex-col gap-2">
      <h3 id={id} className="m-0 label-small text-muted-foreground">
        Triggers
      </h3>
      <p className="m-0 text-body text-muted-foreground">
        They fire on run events while the app runs, with no panel open. A read runs at once; a change waits in the bell for you.
      </p>
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {(e.triggers ?? []).map((t) => (
          <li key={t.index} className="flex flex-col gap-1">
            <span className="text-body text-ink">
              {t.title} <span className="mono-meta text-muted-foreground">on {whenText(t)}</span>
            </span>
            <code className="break-all mono-meta text-ink-2">{t.line}</code>
            {t.changes ? (
              <label className="flex items-center gap-2 text-body text-ink-2" title={noSwitch}>
                <input
                  type="checkbox"
                  checked={!!t.auto}
                  disabled={!!noSwitch}
                  onChange={(event) => void flip(t, event.target.checked)}
                  className="accent-[var(--fd-route)]"
                />
                Run without asking in this project
              </label>
            ) : (
              <span className="mono-meta text-muted-foreground">reads: runs at once</span>
            )}
          </li>
        ))}
      </ul>
      {fired.length > 0 && (
        <>
          <h4 className="m-0 label-small text-muted-foreground">Lately</h4>
          <ul aria-label="What its triggers did lately" className="m-0 flex list-none flex-col gap-1 p-0">
            {fired.map((f) => (
              <li key={`${f.at}-${f.seq}-${f.trigger}`} className="flex flex-wrap items-center gap-2 text-body">
                <Lamp state={OUTCOMES[f.outcome]?.lamp ?? 'off'} decorative />
                <span className="text-ink">{f.title}</span>
                <span className="text-ink-2">{OUTCOMES[f.outcome]?.word ?? f.outcome}</span>
                <span className="mono-meta text-muted-foreground">
                  {f.event} #{f.seq} · {ago(now - f.at)}
                </span>
                {f.detail && <span className="w-full pl-[17px] text-[12px] text-muted-foreground">{f.detail}</span>}
              </li>
            ))}
          </ul>
        </>
      )}
      {failure && (
        <p role="alert" className="m-0 text-body text-alert-ink">
          {failure}
        </p>
      )}
    </section>
  )
}

const ELSEWHERE = '' // the "built by" choice for an AI the user runs elsewhere

interface NewForm {
  template: Template
  name: string
  description: string
  chosen: string | null // who builds it
  prompt?: string // the folder is made: the prompt for the AI elsewhere, copied or not
  copied?: boolean
}

const NEW_FORM: NewForm = { template: 'panel', name: '', description: '', chosen: null }

// The starters the app writes (extensions.Templates), each with what a person would want of it.
const TEMPLATES: { id: Template; title: string; icon: IconName; text: string; name: string; example: string }[] = [
  {
    id: 'panel',
    title: 'A panel',
    icon: 'kit:panel-right',
    text: 'Shows something beside Forge’s own panels, and runs a command or two.',
    name: 'CI board',
    example: "A panel with the repository's GitHub Actions workflows and their last runs; open a run's log; re-run a failed run after I confirm.",
  },
  {
    id: 'app',
    title: 'An app',
    icon: 'kit:app-window',
    text: 'A page of its own on the bar, a document in the project, an AI beside it with tools for it.',
    name: 'Whiteboard',
    example: 'A whiteboard for this project: sticky notes and arrows on a page I can zoom, kept as a file. An AI beside it that adds, moves and groups the notes with me.',
  },
]

// NewExtension (X16): the user names and describes an extension and picks the AI that builds it. The
// app writes the starter and the skill into a new folder among its drafts and loads it; a harness
// opens there in a terminal, beside this panel, with the description typed in for the user to send.
// For an AI elsewhere, the app copies the prompt instead. The draft runs once its card is accepted.
function NewExtension({ onClose, onStarted }: { onClose: () => void; onStarted: (key: string) => void }) {
  const id = useId()
  const commands = useCommands()
  const report = useHarnesses()
  const installed = (report?.harnesses ?? []).filter((h) => h.state !== 'missing')
  const [form, setForm] = useKept('new-extension', NEW_FORM)
  const { name, description, prompt } = form
  const template = TEMPLATES.find((t) => t.id === form.template) ?? TEMPLATES[0]
  const [state, setState] = useState<{ busy?: boolean; error?: string }>({})
  const builder = form.chosen ?? installed[0]?.id ?? ELSEWHERE
  const ready = name.trim() !== '' && description.trim() !== ''
  const close = () => {
    setForm(NEW_FORM)
    onClose()
  }

  const start = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!ready || state.busy || prompt) return
    setState({ busy: true })
    let draft: Extension
    try {
      draft = await startDraft(name.trim(), template.id)
    } catch (error) {
      setState({ error: message(error) })
      return
    }
    refreshExtensions()
    const dir = draft.dir ?? ''
    if (builder === ELSEWHERE) {
      const text = buildPrompt(description, dir, false, template.id)
      const copied = await copyText(text).then(
        () => true,
        () => false,
      )
      setForm({ ...form, prompt: text, copied })
      setState({})
      onStarted(draft.key)
      return
    }
    try {
      const session = await openHarness(builder, { dir, typed: buildPrompt(description, dir, true, template.id) })
      commands.openPanelBeside('terminals')
      showTerminal(session.id)
      onStarted(draft.key)
      close()
    } catch (error) {
      setState({ error: `The folder is ready (${dir}), but ${builder} did not open: ${message(error)}` })
      onStarted(draft.key)
    }
  }

  return (
    <form aria-labelledby={id} onSubmit={(event) => void start(event)} data-slot="new-extension" className="flex flex-col gap-3 border-b border-rule-2 bg-module-2 px-3 py-3">
      <h2 id={id} className="m-0 text-panel text-ink-strong">
        New extension
      </h2>
      <fieldset className="m-0 grid max-w-[640px] gap-2 border-0 p-0 sm:grid-cols-2">
        <legend className="mb-1.5 p-0 label-small text-muted-foreground">What it is</legend>
        {TEMPLATES.map((t) => (
          <label
            key={t.id}
            className="flex cursor-default items-start gap-2.5 rounded-key border border-rule px-3 py-2.5 hover:bg-module has-checked:border-rule-2 has-checked:bg-key has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-route"
          >
            <input type="radio" name={`${id}-template`} value={t.id} checked={t.id === template.id} disabled={!!prompt} onChange={() => setForm({ ...form, template: t.id })} className="sr-only" />
            <Icon name={t.icon} size={16} className={cn('mt-0.5 flex-none', t.id === template.id ? 'text-ink-strong' : 'text-muted-foreground')} />
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="font-semibold text-ink-strong">{t.title}</span>
              <span className="text-[12px] text-pretty text-muted-foreground">{t.text}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <Field>
        <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
        <Input id={`${id}-name`} value={name} maxLength={60} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder={template.name} className="max-w-80" />
      </Field>
      <Field>
        <FieldLabel htmlFor={`${id}-what`}>What it does</FieldLabel>
        <Textarea
          id={`${id}-what`}
          value={description}
          maxLength={2000}
          rows={4}
          onChange={(event) => setForm({ ...form, description: event.target.value })}
          placeholder={template.example}
        />
        <FieldDescription>Say what it shows, what it may change, and which tools it uses (git, gh, glab).</FieldDescription>
      </Field>
      <Field>
        <FieldLabel htmlFor={`${id}-who`}>Built by</FieldLabel>
        <NativeSelect id={`${id}-who`} size="sm" value={builder} onChange={(event) => setForm({ ...form, chosen: event.target.value })} className="max-w-80 font-mono">
          {installed.map((h) => (
            <NativeSelectOption key={h.id} value={h.id}>
              {h.id}
            </NativeSelectOption>
          ))}
          <NativeSelectOption value={ELSEWHERE}>an AI elsewhere (copy a prompt)</NativeSelectOption>
        </NativeSelect>
        <FieldDescription>
          {builder === ELSEWHERE
            ? 'The app makes the folder and copies a prompt that names it, for an agent you run yourself.'
            : `The app makes the folder, opens ${builder} there in a terminal and types the description in. You send it.`}
        </FieldDescription>
      </Field>
      <FieldError>{state.error}</FieldError>
      {prompt && (
        <Field>
          <FieldLabel htmlFor={`${id}-prompt`}>{form.copied ? 'Copied. The prompt:' : 'This window could not reach the clipboard. Select the prompt and copy it:'}</FieldLabel>
          <Textarea id={`${id}-prompt`} readOnly value={prompt} rows={5} onFocus={(event) => event.currentTarget.select()} className="font-mono text-[12px]" />
        </Field>
      )}
      <div className="flex items-center gap-2">
        {!prompt && (
          <Button type="submit" size="sm" disabled={!ready || state.busy}>
            {builder === ELSEWHERE ? 'Make the folder and copy the prompt' : `Start with ${builder}`}
          </Button>
        )}
        <Button type="button" variant={prompt ? 'outline' : 'ghost'} size="sm" onClick={close}>
          {prompt ? 'Done' : 'Cancel'}
        </Button>
      </div>
    </form>
  )
}

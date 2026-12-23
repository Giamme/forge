// From the index (#/extensions/manage?get=index): the index of known extensions (Giamme/forge-skills), each
// with what it asks for, as the index read it from its manifest, and Install, which fetches the pinned
// commit. The extension is then off until its own card, read from the files installed, is accepted.
import { useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { api } from '@/lib/api'
import { cardLines } from '@/lib/extension-card'
import { refreshExtensions, type Extension, type ExtensionIndex, type IndexEntry } from '@/lib/extensions'
import { useCommands } from '@/workbench/context'
import { fromHere } from '@/workbench/from-here'
import { GetPage } from './extension-get'
import { Failure } from './extension-parts'
import { message } from './use-extension'

// How many extensions the index lists before it is worth a field to find one.
const FIND_FROM = 8

export function IndexBrowser({ extensions, readOnly, onClose, onInstalled }: { extensions: Extension[]; readOnly: boolean; onClose: () => void; onInstalled: (e: Extension) => void }) {
  const store = useCommands()
  const [index, setIndex] = useState<ExtensionIndex | null>(null)
  const [state, setState] = useState<{ busy?: string; error?: string; about?: string }>({ busy: 'read' }) // about: the one that could not be installed
  const [find, setFind] = useState('')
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
    const way = fromHere(store)
    setState({ busy: entry.id })
    try {
      const e = await api.post<Extension>('/app/extensions/install', { id: entry.id })
      refreshExtensions()
      way.go(() => onInstalled(e), `${entry.name} is installed: read what it asks for`)
    } catch (error) {
      setState({ error: message(error), about: entry.id })
      way.failed(`${entry.name} was not installed`, message(error))
    }
  }
  const all = index?.extensions ?? []
  const words = find.trim().toLowerCase()
  const shown = all.filter((entry) => [entry.name, entry.id, entry.about, entry.repo, ...(entry.tags ?? [])].some((text) => text?.toLowerCase().includes(words)))
  return (
    <GetPage
      slot="extension-index"
      title="From the index"
      about="Extensions other people made, each with what it asks for. An install fetches the commit the index pins, and nothing of it runs until you accept its own card."
      onClose={onClose}
      keys={
        <Button size="sm" variant="ghost" disabled={!!state.busy} title={index?.url} onClick={() => void read()}>
          Read it again
        </Button>
      }
    >
      {state.busy === 'read' && (
        <p aria-busy="true" className="m-0 text-body text-ink-2">
          Reading the index.
        </p>
      )}
      {index?.note && <p className="m-0 text-body text-ink-2">The index could not be read now ({index.note}); this is the copy kept from earlier.</p>}
      <Failure>{!state.about && state.error}</Failure>
      {index && all.length === 0 && <p className="m-0 text-body text-ink-2">The index lists no extension yet.</p>}
      {all.length >= FIND_FROM && <Input aria-label="Find in the index" placeholder="Find by name or by what it does" value={find} onChange={(event) => setFind(event.target.value)} className="max-w-96" />}
      {all.length > 0 && !shown.length && <p className="m-0 text-body text-ink-2">Nothing in the index has those words.</p>}
      {shown.length > 0 && (
        <ul className="m-0 flex list-none flex-col p-0">
          {shown.map((entry) => (
            <Entry
              key={`${entry.id} ${entry.repo}`}
              entry={entry}
              here={extensions.find((e) => e.key === entry.installed)}
              busy={state.busy}
              error={state.about === entry.id ? state.error : undefined}
              off={readOnly ? 'The app is read-only: it installs no extension.' : undefined}
              onInstall={() => void install(entry)}
              onGo={onInstalled}
            />
          ))}
        </ul>
      )}
    </GetPage>
  )
}

const short = (commit: string) => commit.slice(0, 7)

// standing says how the extension of this name that is installed stands to the index's.
const standing = (entry: IndexEntry) => (entry.current ? 'installed' : entry.elsewhere ? 'installed from elsewhere' : 'installed, and the index has an update')

interface EntryProps {
  entry: IndexEntry
  here?: Extension // the installed one with its id
  busy?: string
  error?: string
  off?: string
  onInstall: () => void
  onGo: (e: Extension) => void
}

function Entry({ entry, here, busy, error, off, onInstall, onGo }: EntryProps) {
  const name = entry.name || entry.id
  const asks = cardLines({ permissions: entry.permissions ?? {} })
  const changes = entry.changes ?? []
  return (
    <li className="flex flex-col gap-2 border-t border-rule py-4 first:border-t-0 first:pt-1">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-item text-ink-strong">{name}</span>
        {entry.version && <Badge>{entry.version}</Badge>}
        <span className="ml-auto flex items-center gap-2.5">
          {entry.installed ? (
            <>
              <span className="text-body text-muted-foreground">{standing(entry)}</span>
              {here && (
                <Button size="sm" variant="ghost" aria-label={`Go to ${name}`} onClick={() => onGo(here)}>
                  Go to it
                </Button>
              )}
            </>
          ) : (
            <Button size="sm" variant="outline" disabled={!!busy || !!off} title={off} onClick={onInstall}>
              {busy === entry.id ? 'Installing…' : 'Install…'}
            </Button>
          )}
        </span>
      </div>
      <Failure>{error}</Failure>
      {entry.about && <p className="m-0 max-w-[76ch] text-body text-pretty text-ink-2">{entry.about}</p>}
      <ul aria-label={`What ${name} asks for`} className="m-0 flex max-w-[76ch] list-disc flex-col gap-0.5 pl-5 text-body text-ink-2 marker:text-muted-foreground">
        {asks.map((line) => (
          <li key={line.key}>{line.text}</li>
        ))}
        {changes.length > 0 && <li>Asks you first, with its exact command, before: {changes.join(', ')}</li>}
        {!asks.length && !changes.length && <li>Nothing: it shows its panels and nothing else</li>}
      </ul>
      <span className="mono-code wrap-anywhere text-muted-foreground">
        {entry.repo}
        {entry.path && entry.path !== '.' ? `/${entry.path}` : ''} at {short(entry.commit)}
        {entry.license ? ` · ${entry.license}` : ''}
      </span>
    </li>
  )
}

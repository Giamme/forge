// From the index (#/extensions/manage?get=index): the index of known extensions (Giamme/forge-skills), each
// with what it asks for, as the index read it from its manifest, and Install, which fetches the pinned
// commit. The extension is then off until its own card, read from the files installed, is accepted.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { PathWords } from '@/components/forge/path-words'
import { Problem } from '@/components/problem'
import { Reading, Unread } from '@/components/say'
import { SearchField } from '@/components/search-field'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { cardLines } from '@/lib/extension-card'
import { modelFacts, sizeText } from '@/lib/extension-models'
import { refreshExtensions, type Extension, type ExtensionIndex, type IndexEntry } from '@/lib/extensions'
import { followOutside } from '@/lib/outside'
import { UPDATES_ADDRESS } from '@/lib/settings'
import { sentence } from '@/lib/words'
import { useCommands } from '@/workbench/context'
import { fromHere } from '@/workbench/from-here'
import { GetPage } from './extension-get'
import { TextLink } from './home-parts'
import { message } from './use-extension'

// How many extensions the index lists before it is worth a field to find one.
const FIND_FROM = 8

// whyUnread is why the index could not be read: what the app said, without what it was about in front.
const whyUnread = (error: string) => error.replace(/^the index of extensions could not be read: /, '')

export function IndexBrowser({ extensions, readOnly, onClose, onInstalled }: { extensions: Extension[]; readOnly: boolean; onClose: () => void; onInstalled: (e: Extension) => void }) {
  const store = useCommands()
  const [index, setIndex] = useState<ExtensionIndex | null>(null)
  const [state, setState] = useState<{ busy?: string; error?: string; about?: string }>({ busy: 'read' }) // about: the one that could not be installed
  const [find, setFind] = useState('')
  const againKey = useRef<HTMLButtonElement>(null)
  // read reads the index anew. A first one that did not come is told until this one has: Try again stands there meanwhile.
  const read = async () => {
    setState((before) => ({ busy: 'read', error: index ? undefined : before.error }))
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
  const unread = !index && !state.about ? state.error : undefined
  const all = index?.extensions ?? []
  const words = find.trim().toLowerCase()
  const shown = all.filter((entry) => [entry.name, entry.id, entry.about, entry.repo, ...(entry.tags ?? [])].some((text) => text?.toLowerCase().includes(words)))
  const list = (entries: IndexEntry[], heading?: string) =>
    entries.length > 0 && (
      <section aria-label={heading ?? 'Extensions'} className="flex flex-col gap-3">
        {heading && <h3 className="m-0 border-t border-rule pt-5 text-item text-ink-strong">{heading}</h3>}
        <ul className="m-0 flex list-none flex-col p-0">
          {entries.map((entry) => (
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
      </section>
    )
  return (
    <GetPage
      slot="extension-index"
      title="From the index"
      about="Extensions you can add, each with what it asks for. An install fetches the commit the index pins, and nothing of it runs until you accept its own card. A model it brings is fetched only when you ask for it."
      onClose={onClose}
      keys={
        !unread && (
          <Button ref={againKey} size="sm" variant="ghost" disabled={!!state.busy} title={index?.url} onClick={() => void read()}>
            Read it again
          </Button>
        )
      }
    >
      {unread && <Unread title="The index could not be read" why={whyUnread(unread)} onAgain={read} then={againKey} />}
      {state.busy === 'read' && !unread && <Reading what="the index" className="p-0" />}
      {index?.note && <p className="m-0 text-body text-ink-2">The index could not be read just now, so this is the copy from earlier: {sentence(index.note)}</p>}
      <Problem text={!unread && !state.about && state.error} />
      {index && all.length === 0 && <p className="m-0 text-body text-ink-2">The index lists no extension yet.</p>}
      {all.length >= FIND_FROM && <SearchField label="Find in the index" placeholder="Find by name or by what it does" value={find} onValue={setFind} className="max-w-96" />}
      {all.length > 0 && !shown.length && <p className="m-0 text-body text-ink-2">Nothing in the index has those words.</p>}
      {list(shown.filter((entry) => !isExample(entry)))}
      {list(shown.filter(isExample), 'Examples to learn from')}
    </GetPage>
  )
}

const short = (commit: string) => commit.slice(0, 7)

// standing says how the extension of this name that is installed stands to the index's.
function standing(entry: IndexEntry): string {
  if (entry.current) return 'Installed'
  if (entry.elsewhere) return 'Installed from elsewhere'
  return entry.newer ? 'Installed. Its update needs a newer Forge' : 'Installed, and the index has an update'
}

const UpdateForge = () => <TextLink href={UPDATES_ADDRESS}>Update Forge</TextLink>

const isExample = (entry: IndexEntry) => entry.tags?.includes('example') ?? false

// Fact is one thing to know before an install: what it is about, and beside it (above it, where there is no room) the thing.
function Fact({ about, children }: { about: string; children: ReactNode }) {
  return (
    <div className="grid gap-x-4 gap-y-0.5 @min-[520px]:grid-cols-[88px_minmax(0,1fr)]">
      <dt className="text-[12px] leading-[19px] text-muted-foreground">{about}</dt>
      <dd className="m-0 flex min-w-0 flex-col gap-1.5 text-body text-pretty text-ink-2">{children}</dd>
    </div>
  )
}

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
  // The card's own words, but for a program: its commands are on the card one reads after the install.
  const asks = cardLines({ permissions: entry.permissions ?? {}, capabilities: entry.capabilities }).map((line) => (line.kind === 'program' ? { ...line, text: `Run ${line.code}, with no command but those on its card` } : line))
  const { changes = [], models = [], local = [], tools = 0 } = entry
  return (
    <li className="flex flex-col gap-2 border-t border-rule py-4 first:border-t-0 first:pt-1">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-item text-ink-strong">{name}</span>
        {entry.version && <Badge>{entry.version}</Badge>}
        <span className="ml-auto flex items-center gap-2.5">
          {entry.installed ? (
            <>
              <span className="text-body text-muted-foreground">{standing(entry)}</span>
              {entry.newer && <UpdateForge />}
              {here && (
                <Button size="sm" variant="ghost" aria-label={`Go to ${name}`} onClick={() => onGo(here)}>
                  Go to it
                </Button>
              )}
            </>
          ) : entry.newer ? (
            <>
              <span className="text-body text-muted-foreground">Needs a newer Forge</span>
              <UpdateForge />
            </>
          ) : (
            <Button size="sm" variant="outline" disabled={!!busy || !!off} title={off} aria-label={`${busy === entry.id ? 'Installing' : 'Install'} ${name}`} onClick={onInstall}>
              {busy === entry.id ? 'Installing…' : 'Install…'}
            </Button>
          )}
        </span>
      </div>
      <Problem text={error} />
      {entry.about && <p className="m-0 max-w-[76ch] text-body text-pretty text-ink-2">{entry.about}</p>}
      <dl className="@container m-0 flex max-w-[84ch] flex-col gap-2">
        {models.length > 0 && (
          <Fact about={models.length === 1 ? 'Model' : 'Models'}>
            {models.map((m) => (
              <span key={m.id} className="flex flex-col">
                <span className="text-ink">
                  {m.title}, {m.size > 0 ? sizeText(m.size) : 'which comes with it'}
                </span>
                <span>
                  {modelFacts(m).join(' · ')}
                  {m.home && (
                    <>
                      {' · '}
                      <a href={m.home} target="_blank" rel="noreferrer noopener" onClick={followOutside} onAuxClick={followOutside}>
                        About the model
                      </a>
                    </>
                  )}
                </span>
              </span>
            ))}
          </Fact>
        )}
        {local.length > 0 && (
          <Fact about="Talks to">
            {local.map((p) => (
              <span key={p.id} className="flex flex-col">
                <span className="text-ink">
                  {p.title} on this computer, while you run it{p.optional ? '. It works without it, too' : ''}
                </span>
                {p.about && <span>{p.about}</span>}
              </span>
            ))}
          </Fact>
        )}
        {tools > 0 && <Fact about="Your AI">{tools === 1 ? 'Gets 1 tool' : `Gets ${tools} tools`}</Fact>}
        {(asks.length > 0 || changes.length > 0) && (
          <Fact about="Asks to">
            <ul aria-label={`What ${name} asks for`} className="m-0 flex list-none flex-col gap-0.5 p-0">
              {asks.map((line) => (
                <li key={line.key}>{line.text}</li>
              ))}
              {changes.length > 0 && <li>Ask you first, with its exact command, before: {changes.join(', ')}</li>}
            </ul>
          </Fact>
        )}
        {!asks.length && !changes.length && !models.length && !local.length && !tools && <Fact about="Asks for">Nothing: it shows its panels and nothing else</Fact>}
      </dl>
      <span className="mono-code wrap-anywhere text-muted-foreground">
        <PathWords text={entry.path && entry.path !== '.' ? `${entry.repo}/${entry.path}` : entry.repo} /> at {short(entry.commit)}
        {entry.license ? ` · ${entry.license}` : ''}
      </span>
    </li>
  )
}

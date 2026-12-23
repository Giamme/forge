// From a repository (#/extensions/manage?get=from): the person names one, on GitHub or anywhere git reaches over
// https, or a folder of this computer. The app fetches what stands there now and checks it, and the extension is off
// until its card is accepted. A repository with several is asked which one; one that is installed already gives way
// only when the person says so.
import { useId, useState, type FormEvent } from 'react'
import { FolderPicker } from '@/components/folder-picker'
import { Icon } from '@/components/icons'
import { Problem } from '@/components/problem'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { api, RequestError } from '@/lib/api'
import { refreshExtensions, type Extension } from '@/lib/extensions'
import { useKept } from '@/lib/kept'
import { useCommands } from '@/workbench/context'
import { fromHere } from '@/workbench/from-here'
import { GetPage } from './extension-get'
import { message } from './use-extension'

const ANY_FOLDER = { title: 'Pick the extension’s folder', about: 'The folder that holds its forge-extension.json. It is copied: what you change there later is not in the app until you add it again.' }

// An extension a repository has, by its folder there.
interface Found {
  path: string
  id?: string
  name?: string
}

interface State {
  busy?: string // the folder being fetched, "" when none was named
  error?: string
  found?: Found[] // to choose from
  there?: string // the folder of the one that is installed already
}

const foundIn = (error: unknown): Found[] => {
  const found = error instanceof RequestError && error.body && typeof error.body === 'object' ? (error.body as { found?: unknown }).found : undefined
  return Array.isArray(found) ? found.filter((f): f is Found => !!f && typeof f === 'object' && typeof (f as Found).path === 'string') : []
}

export function FromRepository({ readOnly, onClose, onInstalled }: { readOnly: boolean; onClose: () => void; onInstalled: (e: Extension) => void }) {
  const id = useId()
  const store = useCommands()
  const [from, setFrom] = useKept('extension-from', '')
  const [browsing, setBrowsing] = useState(false)
  const [state, setState] = useState<State>({})
  const busy = state.busy !== undefined
  const off = readOnly ? 'The app is read-only: it installs no extension.' : undefined
  const typed = from.trim()

  const get = async (path = '', replace = false) => {
    if (!typed || busy || off) return
    const way = fromHere(store)
    setState({ ...state, busy: path, error: undefined })
    try {
      const e = await api.post<Extension>('/app/extensions/install', { from: typed, ...(path ? { path } : {}), ...(replace ? { replace } : {}) })
      refreshExtensions()
      setFrom('')
      setState({})
      way.go(() => onInstalled(e), `${e.name} is installed: read what it asks for`)
    } catch (error) {
      const several = foundIn(error)
      const found = several.length ? several : path ? state.found : undefined
      if (error instanceof RequestError && error.status === 409) setState({ found, there: path })
      else setState({ found, error: several.length ? undefined : message(error) })
      way.failed('The extension was not installed', message(error))
    }
  }
  const change = (text: string) => {
    setFrom(text)
    setState({})
  }
  return (
    <GetPage
      slot="extension-from"
      title="From a repository"
      about="An extension somebody sent you, or one of your own. The app copies what stands there now, and nothing of it runs until you accept its card."
      onClose={onClose}
    >
      <form
        aria-label="From a repository"
        onSubmit={(event: FormEvent) => {
          event.preventDefault()
          void get()
        }}
        className="flex max-w-[680px] flex-col gap-5"
      >
        <Field>
          <FieldLabel htmlFor={`${id}-from`}>Repository or folder</FieldLabel>
          <span className="flex items-center gap-1.5">
            <Input
              id={`${id}-from`}
              aria-describedby={`${id}-what`}
              value={from}
              maxLength={600}
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => change(event.target.value)}
              placeholder="owner/repo"
              className="min-w-0 flex-1 font-mono"
            />
            <Button type="button" variant="outline" onClick={() => setBrowsing(true)}>
              <Icon name="folder" size={14} />
              Browse
            </Button>
          </span>
          <FieldDescription id={`${id}-what`}>
            On GitHub: <code>owner/repo</code>, with <code>@tag</code> or <code>@branch</code> after it for another version, or a link to a folder in it. Elsewhere: its https address. On this computer: the
            whole path of its folder.
          </FieldDescription>
        </Field>
        <Problem text={state.error} />
        {state.found && (
          <section aria-label="Which one" className="flex flex-col gap-1.5">
            <h3 className="m-0 text-item text-ink-strong">Which one?</h3>
            <p className="m-0 text-body text-ink-2">{state.found.length === 1 ? 'The repository has one, in another folder.' : 'The repository has these, each in a folder of its own.'}</p>
            <ul className="m-0 flex list-none flex-col p-0">
              {state.found.map((f) => (
                <li key={f.path} className="flex items-center gap-3 border-t border-rule py-2 last:border-b">
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-ink-strong">{f.name || f.id || f.path}</span>
                    <span className="mono-code truncate text-muted-foreground">{f.path || 'at its root'}</span>
                  </span>
                  <Button type="button" size="sm" variant="outline" disabled={busy || !!off} title={off} aria-label={`Get ${f.name || f.path}`} onClick={() => void get(f.path)}>
                    {state.busy === f.path && f.path ? 'Getting it…' : 'Get it'}
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        )}
        {state.there !== undefined && (
          <p role="alert" className="m-0 flex flex-wrap items-center gap-2.5 text-body text-ink">
            One with the same id is installed already.
            <Button type="button" size="sm" variant="outline" disabled={busy || !!off} title={off} onClick={() => void get(state.there, true)}>
              Put this one in its place
            </Button>
          </p>
        )}
        {!state.found && state.there === undefined && (
          <div className="flex items-center gap-2">
            <Button type="submit" disabled={!typed || busy || !!off} title={off}>
              {busy ? 'Getting it…' : 'Get it'}
            </Button>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
          </div>
        )}
      </form>
      <FolderPicker open={browsing} onOpenChange={setBrowsing} current={typed.startsWith('/') ? typed : ''} any={ANY_FOLDER} onPick={change} />
    </GetPage>
  )
}

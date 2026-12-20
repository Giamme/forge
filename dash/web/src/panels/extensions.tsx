// Extensions (X7, #365): the extensions the app found, each with where it comes from and its state, and
// for the picked one its consent card, its switch, its settings, its problems and Remove. Nothing an
// extension asks for runs before the user accepts its card here; the card names every permission,
// each program by its full path and each action by its command line. Read-only mode changes nothing.
import { useId, useState, type ReactNode } from 'react'
import { Lamp, type LampState } from '@/components/forge/lamp'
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
import { Empty, EmptyDescription, EmptyTitle } from '@/components/ui/empty'
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { api, RequestError } from '@/lib/api'
import { cardDiff, cardLines, type CardLine } from '@/lib/extension-card'
import { useContributionProblems } from '@/lib/extension-contributions'
import { askSecret, saveSecret } from '@/lib/extension-prompts'
import { refreshExtensions, useExtensions, type Extension, type ExtensionProblem, type ExtensionSource, type ExtensionState, type ManifestSetting } from '@/lib/extensions'
import { useAppStatus } from '@/lib/live'
import { ago, useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { Copy, Foot, Say } from './library-parts'

const STATES: Record<ExtensionState, { lamp: LampState; word: string }> = {
  on: { lamp: 'green', word: 'on' },
  off: { lamp: 'off', word: 'off' },
  consent: { lamp: 'hollow-red', word: 'waits for your OK' },
  changed: { lamp: 'hollow-red', word: 'asks for something new' },
  problems: { lamp: 'red', word: 'has problems' },
}

const GROUPS: { source: ExtensionSource; title: string }[] = [
  { source: 'dev', title: 'Being written (forge dash ext dev)' },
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
  const list = useExtensions()
  const status = useAppStatus()
  const readOnly = !!status?.read_only
  const extensions = list?.extensions ?? []
  const [picked, setPicked] = useState('')
  const current = extensions.find((e) => e.key === picked) ?? extensions.find((e) => e.key === firstPick(extensions))

  if (!list) return <Say busy>Reading the extensions.</Say>
  return (
    <div data-slot="extensions" className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 overflow-auto">
        {extensions.length === 0 ? (
          <Empty className="px-4 py-6">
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
                          <Row extension={e} current={e.key === current?.key} onPick={() => setPicked(e.key)} />
                        </li>
                      ))}
                    </ul>
                  </section>
                )
              })}
            </nav>
            {current && <Detail key={current.key} extension={current} readOnly={readOnly} project={list.project ?? ''} />}
          </>
        )}
      </div>
      <Foot>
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
  const meta = [e.id || e.key, e.version, TRUST[e.trust]].filter(Boolean).join(' · ')
  return (
    <button
      type="button"
      aria-current={current || undefined}
      onClick={onPick}
      className={cn('flex w-full flex-col gap-0.5 border-b border-rule px-3 py-2 text-left', current && 'bg-module-2 shadow-[inset_2px_0_0_var(--fd-route)]')}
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

function Detail({ extension: e, readOnly, project }: { extension: Extension; readOnly: boolean; project: string }) {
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
    <section aria-labelledby={headingId} data-slot="extension-detail" className="flex flex-col gap-4 border-t border-rule-2 px-3 py-3">
      <header className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id={headingId} className="m-0 text-panel text-ink-strong">
            {e.name}
          </h2>
          {e.version && <Badge>{e.version}</Badge>}
          <Badge variant="label">{TRUST[e.trust]}</Badge>
        </div>
        {e.about && <p className="m-0 text-body text-ink-2">{e.about}</p>}
        {e.dir && <p className="m-0 break-all mono-meta text-muted-foreground">{e.dir}</p>}
      </header>

      {e.state === 'consent' && (
        <Card title={`${e.name} asks to`} lines={cardLines(e.asks, e.programs, e.unsure)} empty="It asks for nothing: it shows its panels and nothing else.">
          <p className="m-0 text-body text-muted-foreground">Nothing of it runs until you allow it. You can turn it off or remove it at any time.</p>
          <div>
            <Button disabled={busy || !!off} title={off} onClick={() => run('/app/extensions/allow', { key: e.key, project: scope, digest: e.digest })}>
              Allow and turn on
            </Button>
          </div>
        </Card>
      )}
      {e.state === 'changed' && (
        <Card title={`${e.name} now asks for something else`} lines={cardDiff(e.allowed, e.asks, e.programs, e.unsure)}>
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
            <span className="text-body text-ink">{e.state === 'on' ? 'It is on: its panels are in the palette and the rail.' : 'It is off: nothing of it runs.'}</span>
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
          {e.files_changed && <p className="m-0 text-body text-muted-foreground">Its files changed since you allowed it; what it asks for is the same.</p>}
          <details>
            <summary className="cursor-pointer label-small text-muted-foreground">What you allowed</summary>
            <Lines lines={cardLines(e.asks, e.programs, e.unsure)} empty="Nothing: it shows its panels and nothing else." />
          </details>
        </div>
      )}
      {e.state === 'problems' && <p className="m-0 text-body text-alert-ink">It has problems, so it cannot run. Fix them in its folder; the app reads it again on its own.</p>}
      {failure && (
        <p role="alert" className="m-0 text-body text-alert-ink">
          {failure}
        </p>
      )}

      {(e.state === 'on' || e.state === 'off') && Object.keys(e.manifest?.settings ?? {}).length > 0 && (
        // Keyed by the values in effect: saved here or elsewhere, the form shows them.
        <Settings key={JSON.stringify(e.settings ?? {})} extension={e} scope={scope} off={off} />
      )}

      {(e.state === 'on' || e.state === 'off') && Object.keys(e.manifest?.secrets ?? {}).length > 0 && <Secrets extension={e} scope={scope} off={off} />}

      <Problems extension={e} />

      {e.source === 'user' && (
        <div>
          <Button variant="destructive" size="sm" disabled={busy || !!off} title={off} onClick={() => setRemoving(true)}>
            Remove…
          </Button>
          <AlertDialog open={removing} onOpenChange={setRemoving}>
            <AlertDialogContent className="w-[min(460px,calc(100vw-32px))]">
              <AlertDialogBody>
                <AlertDialogTitle>Remove {e.name}?</AlertDialogTitle>
                <AlertDialogDescription>
                  Its folder is deleted, and so are your OK and the secrets you typed for it: added again, it asks again. What it stored for itself stays in the app’s state folder.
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
          {line.code && <code className="block overflow-x-auto rounded-(--fd-radius-key) bg-well px-2 py-1 mono-meta whitespace-pre text-ink-2">{line.code}</code>}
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

function Problems({ extension: e }: { extension: Extension }) {
  const id = useId()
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
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <h3 id={id} className="m-0 label-small text-muted-foreground">
          Problems
        </h3>
        <span className="ml-auto">
          <Copy command={text} title="The problems, for an AI">
            Copy for an AI
          </Copy>
        </span>
      </div>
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

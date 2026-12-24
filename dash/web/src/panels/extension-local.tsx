// The programs of this computer that an extension talks to (Contract 12), on its page under Manage: whether each runs,
// the port the app looks for it on, a switch that shuts the way to it, and the last calls, so that a person sees what
// goes there. The app looks again every few seconds while this shows.
import { useId, useState } from 'react'
import { Lamp, type LampState } from '@/components/forge/lamp'
import { PathWords } from '@/components/forge/path-words'
import { Problem } from '@/components/problem'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { changeLocal, useLocal, type LocalCallRecord, type LocalChange, type LocalPhase, type LocalState } from '@/lib/extension-local'
import { sizeText } from '@/lib/extension-models'
import type { Extension } from '@/lib/extensions'
import { ago, useNow } from '@/lib/time'
import { sentence } from '@/lib/words'
import { Section } from './extension-parts'
import { message } from './use-extension'

const PHASES: Record<LocalPhase, { lamp: LampState; word: string }> = {
  '': { lamp: 'off', word: 'not looked for yet' },
  running: { lamp: 'green', word: 'runs' },
  missing: { lamp: 'off', word: 'does not run' },
  locked: { lamp: 'hollow-red', word: 'wants a key' },
  off: { lamp: 'off', word: 'you switched it off here' },
}

export function ExtensionLocal({ extension: e, off }: { extension: Extension; off?: string }) {
  const mine = (useLocal(e.key) ?? []).filter((p) => p.extension === e.key)
  if (!mine.length) return null
  return (
    <Section
      title="Local programs"
      slot="extension-local"
      about="Programs that you run on this computer, and that it may talk to. The app makes every call itself, and only those you allowed. What a program does with what it hears is up to that program."
    >
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {mine.map((p) => (
          <Program key={p.id} program={p} off={off} />
        ))}
      </ul>
    </Section>
  )
}

function Program({ program: p, off }: { program: LocalState; off?: string }) {
  const id = useId()
  const [failure, setFailure] = useState('')
  const change = async (what: LocalChange) => {
    setFailure('')
    try {
      await changeLocal(what)
      return true
    } catch (error) {
      setFailure(message(error))
      return false
    }
  }
  const phase = PHASES[p.state]
  const at = { key: p.extension, program: p.id }
  return (
    <li data-program={p.id} className="flex flex-col gap-2 rounded-(--fd-radius-plate) border border-rule-2 bg-module-2 px-3 py-2.5">
      <div className="flex min-h-key flex-wrap items-center gap-x-2 gap-y-1.5">
        <Lamp state={phase.lamp} decorative />
        <span id={id} className="font-semibold text-ink-strong">
          {p.title}
        </span>
        <span className="mono-meta text-muted-foreground">
          {phase.word}
          {p.state === 'running' && p.said ? `, ${p.said}` : ''}
        </span>
        <span className="ml-auto flex items-center gap-2 text-body text-ink-2">
          <label htmlFor={`${id}-on`}>May talk to it</label>
          <Switch id={`${id}-on`} checked={p.state !== 'off'} disabled={!!off} title={off} onCheckedChange={(on) => void change({ ...at, do: on ? 'on' : 'off' })} />
        </span>
      </div>
      {p.about && <p className="m-0 text-body text-pretty text-ink-2">{p.about}</p>}
      {p.problem && <p className="m-0 text-body text-pretty text-ink-2">{sentence(p.problem)}</p>}
      <Port key={p.port} program={p} off={off} use={(port) => change({ ...at, do: 'port', port })} />
      <Problem text={failure} />
      {p.calls.length > 0 && <Calls calls={p.calls} title={p.title} />}
    </li>
  )
}

// Port is where the app looks for the program: the usual port, or the one that the user moved it to.
function Port({ program: p, off, use }: { program: LocalState; off?: string; use(port: number): Promise<boolean> }) {
  const id = useId()
  const [typed, setTyped] = useState(String(p.port))
  const port = Number(typed)
  const other = typed.trim() !== '' && port !== p.port
  return (
    <form
      className="flex flex-wrap items-center gap-2 text-body text-ink-2"
      onSubmit={(event) => {
        event.preventDefault()
        if (other) void use(port)
      }}
    >
      <label htmlFor={id}>Port</label>
      <Input id={id} type="number" inputMode="numeric" min={1024} max={65535} required value={typed} disabled={!!off} title={off} onChange={(event) => setTyped(event.target.value)} className="w-24" />
      {other ? (
        <Button type="submit" size="sm" variant="outline" disabled={!!off}>
          Look there
        </Button>
      ) : p.port === p.declared ? (
        <span className="text-muted-foreground">the usual one</span>
      ) : (
        <>
          <span className="text-muted-foreground">where you moved it</span>
          <Button size="sm" variant="ghost" disabled={!!off} onClick={() => void use(0)}>
            Back to {p.declared}
          </Button>
        </>
      )}
    </form>
  )
}

const amount = (bytes: number) => (bytes < 1000 ? `${bytes} bytes` : sizeText(bytes))
const took = (millis: number) => (millis >= 1000 ? `${(millis / 1000).toFixed(1)} s` : `${millis} ms`)

function lampOf(call: LocalCallRecord): LampState {
  if (call.running) return 'amber'
  if (call.stopped) return 'off'
  return call.problem || (call.status ?? 0) >= 400 ? 'red' : 'green'
}

function Calls({ calls, title }: { calls: readonly LocalCallRecord[]; title: string }) {
  const now = useNow(1000)
  const going = calls.filter((call) => call.running).length
  return (
    <details>
      <summary className="text-body text-ink-2 hover:text-ink-strong">
        Last calls <span className="mono-meta text-muted-foreground">{calls.length}</span>
        {going > 0 && <span className="mono-meta text-muted-foreground"> · {going} going on</span>}
      </summary>
      <ol aria-label={`The last calls to ${title}, newest first`} className="m-0 list-none p-0 pt-1">
        {calls.map((call) => (
          <li key={`${call.at} ${call.method} ${call.path}`} className="grid grid-cols-[8px_minmax(0,1fr)_auto] items-start gap-x-2.5 border-t border-rule py-1.5 first:border-t-0">
            <Lamp state={lampOf(call)} decorative className="mt-1.5" />
            <span className="flex min-w-0 flex-col">
              <code className="mono-code wrap-anywhere text-ink">
                {call.method} <PathWords text={call.path} />
              </code>
              <span className="text-[12px] text-pretty text-muted-foreground">
                {call.running ? `goes on, ${took(Math.max(0, now - call.at))}` : [call.status && `answered ${call.status}`, call.stopped && 'stopped by its page', call.problem, took(call.ms)].filter(Boolean).join(' · ')}
                {call.sent > 0 && ` · ${amount(call.sent)} sent`}
                {call.got > 0 && ` · ${amount(call.got)} back`}
              </span>
            </span>
            <time dateTime={new Date(call.at).toISOString()} title={new Date(call.at).toLocaleString()} className="mono-meta whitespace-nowrap text-muted-foreground">
              {ago(now - call.at)}
            </time>
          </li>
        ))}
      </ol>
    </details>
  )
}

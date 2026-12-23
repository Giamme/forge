// The models an extension brings (Contract 11), on its page under Manage: what each is and asks of the
// computer, how much of it is here, and getting, pausing and deleting it. Nothing is fetched before the user
// presses Get, here or in the dialog the extension's own page asks for. UnusedModels offers the files no
// extension names any more, and KeptModels is what all of them take, for Storage.
import { useState } from 'react'
import { Lamp, type LampState } from '@/components/forge/lamp'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { changeModel, sizeText, timeLeft, useModels, type ModelPhase, type ModelState } from '@/lib/extension-models'
import { manageAddress, useExtensions, type Extension } from '@/lib/extensions'
import { followOutside } from '@/lib/outside'
import { Failure, Section } from './extension-parts'
import { AddressLink } from './home-parts'
import { SettingsGroup } from './setting-parts'
import { message } from './use-extension'

const PHASES: Record<ModelPhase, { lamp: LampState; word: string }> = {
  missing: { lamp: 'off', word: 'not here yet' },
  waiting: { lamp: 'hollow-amber', word: 'waits for another download' },
  getting: { lamp: 'amber', word: 'on its way' },
  paused: { lamp: 'hollow-amber', word: 'paused' },
  ready: { lamp: 'green', word: 'here' },
  failed: { lamp: 'red', word: 'not fetched' },
}

export function ExtensionModels({ extension: e, off }: { extension: Extension; off?: string }) {
  const list = useModels()
  const [failure, setFailure] = useState('')
  const mine = (list?.models ?? []).filter((m) => m.extension === e.key)
  if (!mine.length) return null
  const change = async (model: string, what: 'get' | 'pause' | 'remove') => {
    setFailure('')
    try {
      await changeModel({ key: e.key, model, do: what })
    } catch (error) {
      setFailure(message(error))
    }
  }
  return (
    <Section
      title="Models"
      slot="extension-models"
      about="They run on this computer, in the extension’s own pages. The app fetches them once, checks every file, and keeps them outside the extension."
    >
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {mine.map((m) => (
          <Model key={m.id} model={m} off={off} change={(what) => void change(m.id, what)} />
        ))}
      </ul>
      <Failure>{failure}</Failure>
    </Section>
  )
}

function Model({ model: m, off, change }: { model: ModelState; off?: string; change(what: 'get' | 'pause' | 'remove'): void }) {
  const phase = PHASES[m.state]
  const going = m.state === 'getting' || m.state === 'waiting'
  const part = m.size > 0 ? Math.min(1, m.have / m.size) : 1
  const left = timeLeft(m)
  const facts = [
    m.license,
    m.needs?.includes('gpu') ? 'needs a graphics card the browser can use (WebGPU)' : '',
    m.memory ? `takes about ${sizeText(m.memory * 1e6)} of memory while it works` : '',
    m.hosts?.length ? `from ${m.hosts.join(', ')}` : '',
  ].filter(Boolean)
  return (
    <li className="flex flex-col gap-2 rounded-(--fd-radius-plate) border border-rule-2 bg-module-2 px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <Lamp state={phase.lamp} decorative />
        <span className="font-semibold text-ink-strong">{m.title}</span>
        <Badge variant="label">{m.size > 0 ? sizeText(m.size) : 'in its folder'}</Badge>
        <span className="mono-meta text-muted-foreground">{phase.word}</span>
        <span className="ml-auto flex items-center gap-2">
          {(m.state === 'missing' || m.state === 'failed' || m.state === 'paused') && (
            <Button size="sm" variant={m.state === 'missing' ? 'default' : 'outline'} disabled={!!off} title={off} onClick={() => change('get')}>
              {m.state === 'missing' ? `Get it, ${sizeText(m.size)}` : m.state === 'paused' ? 'Go on' : 'Try again'}
            </Button>
          )}
          {going && (
            <Button size="sm" variant="outline" disabled={!!off} title={off} onClick={() => change('pause')}>
              Pause
            </Button>
          )}
          {m.size > 0 && (m.state === 'ready' || m.state === 'paused' || (m.state === 'failed' && m.have > 0)) && (
            <Button size="sm" variant="ghost" disabled={!!off} title={off} onClick={() => change('remove')}>
              Delete
            </Button>
          )}
        </span>
      </div>
      {m.about && <p className="m-0 text-body text-ink-2">{m.about}</p>}
      {(going || m.state === 'paused') && (
        <div className="flex flex-col gap-1">
          <Progress value={part} aria-label={`${m.title}, fetched`} />
          <span className="mono-meta text-muted-foreground">
            {sizeText(m.have)} of {sizeText(m.size)}
            {m.state === 'getting' && m.rate ? ` · ${sizeText(m.rate)} a second` : ''}
            {m.state === 'getting' && left ? ` · ${left}` : ''}
          </span>
        </div>
      )}
      {m.problem && <p className="m-0 text-body text-alert-ink">{m.problem}</p>}
      <p className="m-0 text-body text-muted-foreground">
        {facts.join(' · ')}
        {m.home && (
          <>
            {' · '}
            <a href={m.home} target="_blank" rel="noreferrer noopener" onClick={followOutside} onAuxClick={followOutside}>
              About the model
            </a>
          </>
        )}
      </p>
    </li>
  )
}

// KeptModels is every model file the app keeps, by the extension that brought it, with what each takes and the key
// that deletes it: it can be fetched again.
export function KeptModels() {
  const list = useModels()
  const extensions = useExtensions()?.extensions ?? []
  const [failure, setFailure] = useState('')
  const kept = (list?.models ?? []).filter((m) => m.have > 0).sort((a, b) => b.have - a.have)
  if (!list || (!kept.length && !list.unused.files)) return null
  const remove = async (m: ModelState) => {
    setFailure('')
    try {
      await changeModel({ key: m.extension, model: m.id, do: 'remove' })
    } catch (error) {
      setFailure(message(error))
    }
  }
  return (
    <SettingsGroup id="disk-models" title="Models of extensions" about="Small models that run in an extension’s own pages. The app fetched them; one that is deleted can be fetched again.">
      {kept.map((m) => {
        const from = extensions.find((e) => e.key === m.extension)
        return (
          <div key={`${m.extension} ${m.id}`} className="flex min-h-10 items-center gap-3 border-b border-rule px-4 py-1.5 last:border-b-0">
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-[13px] text-ink-strong">{m.title}</span>
              <span className="truncate text-[12px] text-muted-foreground">
                {from ? <AddressLink href={manageAddress(from, extensions)}>{from.name}</AddressLink> : m.extension}
                {m.state !== 'ready' && ` · ${PHASES[m.state].word}`}
              </span>
            </span>
            <span className="flex-none text-right text-[13px] tabular-nums text-ink-strong">{sizeText(m.have)}</span>
            <Button size="sm" variant="ghost" disabled={list.read_only} title={list.read_only ? 'The app is read-only.' : undefined} aria-label={`Delete ${m.title}`} onClick={() => void remove(m)}>
              Delete
            </Button>
          </div>
        )
      })}
      {list.unused.files > 0 && (
        <div className="px-4 py-2.5">
          <UnusedModels readOnly={list.read_only} />
        </div>
      )}
      <Failure>{failure}</Failure>
    </SettingsGroup>
  )
}

export function UnusedModels({ readOnly }: { readOnly: boolean }) {
  const list = useModels()
  const [failure, setFailure] = useState('')
  const unused = list?.unused
  if (!unused?.files) return null
  const clean = async () => {
    setFailure('')
    try {
      await changeModel({ do: 'clean' })
    } catch (error) {
      setFailure(message(error))
    }
  }
  return (
    <section aria-label="Model files nobody uses" data-slot="unused-models" className="flex flex-wrap items-center gap-3 text-body text-ink-2">
      <span>
        {sizeText(unused.bytes)} of model files that no extension uses any more ({unused.files} {unused.files === 1 ? 'file' : 'files'}).
      </span>
      <Button size="sm" variant="outline" disabled={readOnly} title={readOnly ? 'The app is read-only.' : undefined} onClick={() => void clean()}>
        Delete them
      </Button>
      <Failure>{failure}</Failure>
    </section>
  )
}

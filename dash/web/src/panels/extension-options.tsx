// What you set for an extension that you allowed, on its page: its settings, the secrets it may send, and the
// triggers that act on run events with no panel open.
import { useId, useState } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Problem } from '@/components/problem'
import { Button } from '@/components/ui/button'
import { FieldDescription, FieldError } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { whenWords } from '@/lib/extension-events'
import { askSecret, saveSecret } from '@/lib/extension-prompts'
import { refreshExtensions, secretPlace, setTriggerAuto, type Extension, type ManifestSetting, type TriggerInfo } from '@/lib/extensions'
import { begun } from '@/lib/words'
import { Section } from './extension-parts'
import { change, message } from './use-extension'

// valueOf is the form's text for a setting's value.
function valueOf(setting: ManifestSetting, value: unknown): string | boolean {
  if (setting.type === 'switch') return value === true
  return value === undefined || value === null ? '' : String(value)
}

export function ExtensionSettings({ extension: e, scope, off }: { extension: Extension; scope: string; off?: string }) {
  const settings = Object.entries(e.manifest?.settings ?? {})
  const saved = Object.fromEntries(settings.map(([name, s]) => [name, valueOf(s, e.settings?.[name] ?? s.default)]))
  const [form, setForm] = useState<Record<string, string | boolean>>(saved)
  const [state, setState] = useState<{ busy?: boolean; error?: string; saved?: boolean }>({})
  const id = useId()
  const changed = settings.some(([name]) => form[name] !== saved[name])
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
    <Section title="Settings">
      <form
        aria-label="Settings"
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        {settings.map(([name, s]) => {
          const field = `${id}-${name}`
          const value = form[name]
          const set = (next: string | boolean) => {
            setForm((f) => ({ ...f, [name]: next }))
            setState({})
          }
          return (
            <div key={name} className="grid items-start gap-x-6 gap-y-1 @min-[560px]:grid-cols-[210px_minmax(0,1fr)]">
              <label htmlFor={field} className="flex min-h-key items-center text-body text-ink">
                {s.title}
              </label>
              <span className="flex min-w-0 flex-col gap-1">
                {s.type === 'switch' ? (
                  <span className="flex h-key items-center">
                    <input id={field} type="checkbox" checked={value === true} onChange={(event) => set(event.target.checked)} className="size-4 accent-route" />
                  </span>
                ) : s.type === 'choice' ? (
                  <NativeSelect id={field} value={String(value)} onChange={(event) => set(event.target.value)} className="max-w-80">
                    {(s.options ?? []).map((o) => (
                      <NativeSelectOption key={o} value={o}>
                        {begun(o)}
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
                    className={s.type === 'number' ? 'max-w-32' : 'max-w-96'}
                  />
                )}
                {s.help && <FieldDescription>{s.help}</FieldDescription>}
              </span>
            </div>
          )
        })}
        <FieldError>{state.error}</FieldError>
        <div className="flex items-center gap-3">
          <Button type="submit" variant="outline" size="sm" disabled={!changed || state.busy || !!off} title={off}>
            Save settings
          </Button>
          {state.saved && (
            <span role="status" className="mono-meta text-muted-foreground">
              Saved
            </span>
          )}
        </div>
      </form>
    </Section>
  )
}

// Secrets: what the extension may send, each typed in the app's own box and kept by the app; the
// extension and this list see only whether one is set.
export function ExtensionSecrets({ extension: e, scope, off }: { extension: Extension; scope: string; off?: string }) {
  const [failure, setFailure] = useState('')
  const secrets = Object.entries(e.manifest?.secrets ?? {}).sort(([a], [b]) => a.localeCompare(b))
  const forget = async (name: string) => {
    setFailure('')
    try {
      await saveSecret(e.key, scope, name, '')
      refreshExtensions()
    } catch (error) {
      setFailure(message(error))
    }
  }
  return (
    <Section title="Secrets" slot="extension-secrets" about="You type each one into a box of the app’s own. The app keeps it and sends it; the extension never sees it.">
      <ul className="m-0 flex list-none flex-col p-0">
        {secrets.map(([name, secret]) => {
          const set = !!e.secrets_set?.includes(name)
          return (
            <li key={name} className="flex min-h-8 flex-wrap items-center gap-2 border-t border-rule py-1 first:border-t-0">
              <Lamp state={set ? 'green' : 'off'} decorative />
              <span className="text-body text-ink">{secret.title}</span>
              <span className="text-body text-muted-foreground">
                {set ? 'Kept' : 'Not set'} · sent in {secret.header} to {secretPlace(secret, e.manifest?.local)}
              </span>
              <span className="ml-auto flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!!off}
                  title={off}
                  onClick={() =>
                    void askSecret({ extension: e.name, key: e.key, project: scope, name, title: secret.title, header: secret.header, place: secretPlace(secret, e.manifest?.local), set })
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
      <Problem text={failure} />
    </Section>
  )
}

// Triggers lists what the extension does on run events (manifest on). A trigger whose action changes
// something offers it in the bell; its box lets it run without asking, in the picked project only. Only this
// box turns that on. What they did is in Activity.
export function ExtensionTriggers({ extension: e, project, off }: { extension: Extension; project: string; off?: string }) {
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
  return (
    <Section title="Triggers" slot="extension-triggers" about="They act on run events while the app runs, with no panel open. A read runs at once; a change waits in the bell for you.">
      <ul className="m-0 flex list-none flex-col p-0">
        {(e.triggers ?? []).map((t) => (
          <li key={t.index} className="flex flex-col gap-1 border-t border-rule py-2 first:border-t-0 first:pt-0">
            <span className="text-body text-pretty text-ink" title={t.event}>
              {whenWords(t.event, t.when)}: {t.title}
            </span>
            <code className="mono-meta wrap-anywhere text-ink-2">{t.line}</code>
            {t.changes ? (
              <label className="flex items-center gap-2 text-body text-ink-2" title={noSwitch}>
                <input type="checkbox" checked={!!t.auto} disabled={!!noSwitch} onChange={(event) => void flip(t, event.target.checked)} className="accent-route" />
                Run without asking in this project
              </label>
            ) : (
              <span className="mono-meta text-muted-foreground">reads: runs at once</span>
            )}
          </li>
        ))}
      </ul>
      <Problem text={failure} />
    </Section>
  )
}

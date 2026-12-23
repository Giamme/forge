// The app's own dialogs for its extensions (lib/extension-prompts.ts): a request that changes something,
// shown as it would be sent, the box a secret is typed into, a question and a line of text of the page's
// own, and what a model is before the app fetches it. One host, mounted once in the app.
import { useId, useState, type ReactNode } from 'react'
import { Shown } from '@/components/forge/shown'
import { ScrollPre } from '@/components/scroll-pre'
import {
  AlertDialog,
  AlertDialogBody,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { sizeText } from '@/lib/extension-models'
import { endPrompt, isGuarded, saveSecret, usePrompt, type Prompt, type SecretPrompt } from '@/lib/extension-prompts'
import { refreshExtensions } from '@/lib/extensions'
import { spelled } from '@/lib/hidden'
import { followOutside } from '@/lib/outside'
import { useOnceQuiet } from '@/lib/unasked'

const BODY_SHOWN = 4000

export function ExtensionPrompts() {
  const next = usePrompt()
  const prompt = useOnceQuiet(next, !!next?.unasked)
  if (!prompt) return null
  // Keyed by the prompt, so a second one starts from an empty box.
  return <PromptDialog key={prompt.id} prompt={prompt} />
}

function PromptDialog({ prompt }: { prompt: Prompt }) {
  return (
    <AlertDialog open onOpenChange={(open) => !open && endPrompt(prompt.id, false)}>
      <AlertDialogContent guarded={isGuarded(prompt)} className="w-[min(560px,calc(100vw-32px))]">
        {bodyOf(prompt)}
      </AlertDialogContent>
    </AlertDialog>
  )
}

function bodyOf(prompt: Prompt): ReactNode {
  switch (prompt.kind) {
    case 'fetch':
      return <FetchBody prompt={prompt} />
    case 'secret':
      return <SecretBody prompt={prompt} />
    case 'confirm':
      return <ConfirmBody prompt={prompt} />
    case 'line':
      return <LineBody prompt={prompt} />
    case 'model':
      return <ModelBody prompt={prompt} />
  }
}

// Asker says whose question it is: the words are the extension's, the dialog the app's.
function Asker({ name }: { name: string }) {
  return <p className="m-0 label-small text-muted-foreground">{name}</p>
}

function ConfirmBody({ prompt }: { prompt: Prompt & { kind: 'confirm' } }) {
  return (
    <>
      <AlertDialogBody>
        <Asker name={prompt.extension} />
        <AlertDialogTitle>{prompt.title}</AlertDialogTitle>
        {prompt.text && <AlertDialogDescription className="whitespace-pre-line">{prompt.text}</AlertDialogDescription>}
      </AlertDialogBody>
      <AlertDialogFooter>
        <Button variant={prompt.danger ? 'destructive' : 'default'} onClick={() => endPrompt(prompt.id, true)}>
          {prompt.confirm}
        </Button>
        <AlertDialogCancel>{prompt.cancel}</AlertDialogCancel>
      </AlertDialogFooter>
    </>
  )
}

function LineBody({ prompt }: { prompt: Prompt & { kind: 'line' } }) {
  const [value, setValue] = useState(prompt.value)
  const id = useId()
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        if (value.trim()) endPrompt(prompt.id, value.trim())
      }}
    >
      <AlertDialogBody>
        <Asker name={prompt.extension} />
        <AlertDialogTitle>{prompt.title}</AlertDialogTitle>
        {prompt.text && <AlertDialogDescription className="whitespace-pre-line">{prompt.text}</AlertDialogDescription>}
        <Field>
          <FieldLabel htmlFor={id}>{prompt.label}</FieldLabel>
          <Input
            id={id}
            autoFocus
            spellCheck={false}
            maxLength={500}
            value={value}
            placeholder={prompt.placeholder}
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => setValue(event.target.value)}
          />
        </Field>
      </AlertDialogBody>
      <AlertDialogFooter>
        <Button type="submit" disabled={!value.trim()}>
          {prompt.confirm}
        </Button>
        <AlertDialogCancel type="button">Cancel</AlertDialogCancel>
      </AlertDialogFooter>
    </form>
  )
}

// ModelBody says what the user takes on before a download of gigabytes: what it is, how large, from
// where, under which licence, what it needs, and where it stays.
function ModelBody({ prompt }: { prompt: Prompt & { kind: 'model' } }) {
  const { model, extension } = prompt
  const facts: [string, ReactNode][] = [
    ['Size', model.have > 0 ? `${sizeText(model.size)}, ${sizeText(model.have)} of it here already` : sizeText(model.size)],
    ['From', model.hosts?.join(', ') || 'the extension’s own folder'],
    ['Licence', model.license],
  ]
  const needs = [model.needs?.includes('gpu') ? 'a graphics card the browser can use (WebGPU)' : '', model.memory ? `about ${sizeText(model.memory * 1e6)} of memory while it works` : ''].filter(Boolean)
  if (needs.length) facts.push(['Needs', needs.join(', and ')])
  return (
    <>
      <AlertDialogBody>
        <Asker name={extension} />
        <AlertDialogTitle>Get the model {model.title}?</AlertDialogTitle>
        <AlertDialogDescription>
          {model.about ? `${model.about.replace(/[.\s]+$/, '')}. ` : ''}It runs on this computer, in the extension’s own page: what you give it goes nowhere else.
        </AlertDialogDescription>
        <dl data-slot="model-facts" className="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13px]">
          {facts.map(([name, value]) => (
            <div key={name} className="contents">
              <dt className="text-muted-foreground">{name}</dt>
              <dd className="m-0 text-ink">{value}</dd>
            </div>
          ))}
        </dl>
        <p className="m-0 text-[12px] text-muted-foreground">
          The app keeps it with its own data and checks every file. Extensions › Manage shows it, and deletes it.
          {model.home && (
            <>
              {' '}
              <a href={model.home} target="_blank" rel="noreferrer noopener" onClick={followOutside} onAuxClick={followOutside}>
                Read about the model
              </a>
            </>
          )}
        </p>
      </AlertDialogBody>
      <AlertDialogFooter>
        <Button autoFocus onClick={() => endPrompt(prompt.id, true)}>Get it, {sizeText(Math.max(0, model.size - model.have))}</Button>
        <AlertDialogCancel>Not now</AlertDialogCancel>
      </AlertDialogFooter>
    </>
  )
}

function FetchBody({ prompt }: { prompt: Prompt & { kind: 'fetch' } }) {
  const body = prompt.body ?? ''
  return (
    <>
      <AlertDialogBody>
        <AlertDialogTitle>{prompt.program ? `Change something in ${prompt.program.title}?` : 'Send this request?'}</AlertDialogTitle>
        <AlertDialogDescription>
          {prompt.program
            ? `${prompt.extension} asks ${prompt.program.title} on this computer${prompt.program.does ? `: ${prompt.program.does}` : ''}.`
            : `${prompt.extension} asks to send it${prompt.secret ? `, with your secret ${prompt.secret}` : ''}.`}{' '}
          Nothing is sent until you confirm.
        </AlertDialogDescription>
        <code data-slot="request-line" className="block rounded-key bg-field px-2.5 py-1.5 mono-code wrap-anywhere whitespace-pre-wrap text-ink">
          {prompt.method} <Shown text={prompt.url} />
        </code>
        {body && (
          <ScrollPre label="What it sends" className="m-0 max-h-48 overflow-auto rounded-key bg-field px-2.5 py-1.5 mono-code whitespace-pre-wrap text-ink-2">
            {body.length > BODY_SHOWN ? `${spelled(body.slice(0, BODY_SHOWN))}\n… and ${body.length - BODY_SHOWN} more characters` : spelled(body)}
          </ScrollPre>
        )}
      </AlertDialogBody>
      <AlertDialogFooter>
        <Button variant={prompt.method === 'DELETE' ? 'destructive' : 'default'} onClick={() => endPrompt(prompt.id, true)}>
          Send
        </Button>
        <AlertDialogCancel>Cancel</AlertDialogCancel>
      </AlertDialogFooter>
    </>
  )
}

function SecretBody({ prompt }: { prompt: Prompt & SecretPrompt }) {
  const [value, setValue] = useState('')
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)
  const id = useId()
  const save = async () => {
    if (!value.trim()) return
    setBusy(true)
    setFailure('')
    try {
      await saveSecret(prompt.key, prompt.project, prompt.name, value.trim())
      setValue('')
      refreshExtensions()
      endPrompt(prompt.id, true)
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error))
      setBusy(false)
    }
  }
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        void save()
      }}
    >
      <AlertDialogBody>
        <AlertDialogTitle>
          {prompt.set ? 'Change' : 'Type in'} {prompt.title}
        </AlertDialogTitle>
        <AlertDialogDescription>
          For {prompt.extension}. The app keeps it in its own folder, readable by you alone, and sends it only in the {prompt.header} header to{' '}
          {prompt.place}. The extension never sees it.
        </AlertDialogDescription>
        <Field>
          <FieldLabel htmlFor={id}>{prompt.title}</FieldLabel>
          <Input id={id} type="password" autoComplete="off" spellCheck={false} autoFocus value={value} onChange={(event) => setValue(event.target.value)} />
          <FieldDescription>Paste it here; it is not shown again.</FieldDescription>
          {failure && <FieldError>{failure}</FieldError>}
        </Field>
      </AlertDialogBody>
      <AlertDialogFooter>
        <Button type="submit" disabled={busy || !value.trim()}>
          Keep it
        </Button>
        <AlertDialogCancel type="button">Cancel</AlertDialogCancel>
      </AlertDialogFooter>
    </form>
  )
}

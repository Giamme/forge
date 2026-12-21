// The app's own dialogs for its extensions (lib/extension-prompts.ts): a request that changes something,
// shown as it would be sent, and the box a secret is typed into. One host, mounted once in the app.
import { useId, useState } from 'react'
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
import { endPrompt, saveSecret, usePrompt, type Prompt, type SecretPrompt } from '@/lib/extension-prompts'
import { refreshExtensions } from '@/lib/extensions'

const BODY_SHOWN = 4000

export function ExtensionPrompts() {
  const prompt = usePrompt()
  if (!prompt) return null
  // Keyed by the prompt, so a second one starts from an empty box.
  return <PromptDialog key={prompt.id} prompt={prompt} />
}

function PromptDialog({ prompt }: { prompt: Prompt }) {
  return (
    <AlertDialog open onOpenChange={(open) => !open && endPrompt(prompt.id, false)}>
      <AlertDialogContent className="w-[min(560px,calc(100vw-32px))]">{prompt.kind === 'fetch' ? <FetchBody prompt={prompt} /> : <SecretBody prompt={prompt} />}</AlertDialogContent>
    </AlertDialog>
  )
}

function FetchBody({ prompt }: { prompt: Prompt & { kind: 'fetch' } }) {
  const body = prompt.body ?? ''
  return (
    <>
      <AlertDialogBody>
        <AlertDialogTitle>Send this request?</AlertDialogTitle>
        <AlertDialogDescription>
          {prompt.extension} asks to send it{prompt.secret ? `, with your secret ${prompt.secret}` : ''}. Nothing is sent until you confirm.
        </AlertDialogDescription>
        <code data-slot="request-line" className="block overflow-x-auto rounded-(--fd-radius-key) bg-well px-2 py-1 mono-meta whitespace-pre text-ink">
          {prompt.method} {prompt.url}
        </code>
        {body && (
          <pre className="m-0 max-h-48 overflow-auto rounded-(--fd-radius-key) bg-well px-2 py-1 mono-meta whitespace-pre-wrap text-ink-2">
            {body.length > BODY_SHOWN ? `${body.slice(0, BODY_SHOWN)}\n… and ${body.length - BODY_SHOWN} more characters` : body}
          </pre>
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
          {prompt.hosts.join(', ')}. The extension never sees it.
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

// New extension (X16, #374; #/extensions/manage?get=new): the user names and describes an extension and picks
// the AI that builds it. The app writes the starter and the skill into a new folder among its drafts and
// loads it; a harness opens there in a terminal, beside the extension's page, with the description typed in
// for the user to send. For an AI elsewhere, the app copies the prompt instead. The draft runs once its card
// is accepted.
import { useId, useState, type FormEvent } from 'react'
import { Icon, type IconName } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import { copyText } from '@/lib/clipboard'
import { buildPrompt, startDraft, type Template } from '@/lib/extension-drafts'
import { refreshExtensions, type Extension } from '@/lib/extensions'
import { openHarness, useHarnesses } from '@/lib/harnesses'
import { useKept } from '@/lib/kept'
import { showTerminal } from '@/lib/terminals'
import { cn } from '@/lib/utils'
import { useCommands } from '@/workbench/context'
import { fromHere } from '@/workbench/from-here'
import { keysFree } from '@/workbench/panel-focus'
import { GetPage } from './extension-get'
import { message } from './use-extension'

const ELSEWHERE = '' // the "built by" choice for an AI the user runs elsewhere

interface NewForm {
  template: Template
  name: string
  description: string
  chosen: string | null // who builds it
  draft?: Extension // the folder is made, and this is the extension in it
  prompt?: string // for the AI elsewhere, copied or not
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

// onClose leaves the form for the list of extensions; onStarted goes to the page of the one just started.
export function NewExtension({ readOnly, onClose, onStarted }: { readOnly: boolean; onClose: () => void; onStarted: (draft: Extension) => void }) {
  const id = useId()
  const commands = useCommands()
  const report = useHarnesses()
  const installed = (report?.harnesses ?? []).filter((h) => h.state !== 'missing')
  const [form, setForm] = useKept('new-extension', NEW_FORM)
  const { name, description, prompt, draft } = form
  const template = TEMPLATES.find((t) => t.id === form.template) ?? TEMPLATES[0]
  const [state, setState] = useState<{ busy?: boolean; error?: string }>({})
  const builder = form.chosen ?? installed[0]?.id ?? ELSEWHERE
  const ready = name.trim() !== '' && description.trim() !== ''
  const close = () => {
    setForm(NEW_FORM)
    if (draft) onStarted(draft)
    else onClose()
  }

  const start = async (event: FormEvent) => {
    event.preventDefault()
    if (!ready || state.busy || draft) return
    const way = fromHere(commands)
    const free = keysFree()
    setState({ busy: true })
    let made: Extension
    try {
      made = await startDraft(name.trim(), template.id)
    } catch (error) {
      setState({ error: message(error) })
      way.failed(`${name.trim()} was not started`, message(error))
      return
    }
    refreshExtensions()
    const dir = made.dir ?? ''
    if (builder === ELSEWHERE) {
      const text = buildPrompt(description, dir, false, template.id)
      const copied = await copyText(text).then(
        () => true,
        () => false,
      )
      setForm({ ...form, draft: made, prompt: text, copied })
      setState({})
      return
    }
    try {
      const session = await openHarness(builder, { dir, typed: buildPrompt(description, dir, true, template.id) })
      setForm(NEW_FORM)
      way.go(() => {
        onStarted(made)
        commands.openPanelBeside('terminals')
        showTerminal(session.id, free())
      }, `${builder} is open to build ${made.name}`)
    } catch (error) {
      const why = `The folder is ready (${dir}), but ${builder} did not open: ${message(error)}`
      setForm({ ...form, draft: made })
      setState({ error: why })
      way.failed(`${made.name} is not being built yet`, why)
    }
  }

  return (
    <GetPage
      slot="new-extension"
      title="New extension"
      about="Describe it, and an AI builds it here: its panel reloads on each save, and nothing of it runs until you accept its card."
      onClose={close}
    >
      <form aria-label="New extension" onSubmit={(event) => void start(event)} className="flex max-w-[680px] flex-col gap-5">
        <fieldset className="m-0 grid gap-2 border-0 p-0 sm:grid-cols-2">
          <legend className="mb-1.5 p-0 text-[13px] text-ink-2">What it is</legend>
          {TEMPLATES.map((t) => (
            <label
              key={t.id}
              className="flex cursor-default items-start gap-2.5 rounded-key border border-rule px-3 py-2.5 hover:bg-module-2 has-checked:border-rule-2 has-checked:bg-key has-focus-visible:[outline:var(--ring-line)] has-focus-visible:outline-offset-2"
            >
              <input type="radio" name={`${id}-template`} value={t.id} checked={t.id === template.id} disabled={!!draft} onChange={() => setForm({ ...form, template: t.id })} className="sr-only" />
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
          <Input id={`${id}-name`} value={name} maxLength={60} readOnly={!!draft} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder={template.name} className="max-w-80" />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-what`}>What it does</FieldLabel>
          <Textarea
            id={`${id}-what`}
            value={description}
            maxLength={2000}
            rows={6}
            readOnly={!!draft}
            onChange={(event) => setForm({ ...form, description: event.target.value })}
            placeholder={template.example}
          />
          <FieldDescription>Say what it shows, what it may change, and which tools it uses (git, gh, glab).</FieldDescription>
        </Field>
        {!draft && (
          <Field>
            <FieldLabel htmlFor={`${id}-who`}>Built by</FieldLabel>
            <NativeSelect id={`${id}-who`} value={builder} onChange={(event) => setForm({ ...form, chosen: event.target.value })} className={cn('max-w-80', builder !== ELSEWHERE && 'font-mono')}>
              {installed.map((h) => (
                <NativeSelectOption key={h.id} value={h.id}>
                  {h.id}
                </NativeSelectOption>
              ))}
              <NativeSelectOption value={ELSEWHERE}>An AI elsewhere (copy a prompt)</NativeSelectOption>
            </NativeSelect>
            <FieldDescription>
              {builder === ELSEWHERE
                ? 'The app makes the folder and copies a prompt that names it, for an agent you run yourself.'
                : `The app makes the folder, opens ${builder} there in a terminal and types the description in. You send it.`}
            </FieldDescription>
          </Field>
        )}
        <FieldError>{state.error}</FieldError>
        {prompt && (
          <Field>
            <FieldLabel htmlFor={`${id}-prompt`}>{form.copied ? 'Copied. The prompt:' : 'This window could not reach the clipboard. Select the prompt and copy it:'}</FieldLabel>
            <Textarea id={`${id}-prompt`} readOnly value={prompt} rows={6} onFocus={(event) => event.currentTarget.select()} className="font-mono text-[12px]" />
          </Field>
        )}
        <div className="flex items-center gap-2">
          {!draft && (
            <Button type="submit" disabled={!ready || state.busy || readOnly} title={readOnly ? 'The app is read-only: it starts no extension.' : undefined}>
              {builder === ELSEWHERE ? 'Make the folder and copy the prompt' : `Start with ${builder}`}
            </Button>
          )}
          <Button type="button" variant={draft ? 'outline' : 'ghost'} onClick={close}>
            {draft ? 'Go to its page' : 'Cancel'}
          </Button>
        </div>
      </form>
    </GetPage>
  )
}

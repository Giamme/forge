// The dialog that names a thing: a view, a workspace, a terminal. It gives its field the keys as it opens, with the name
// that is there selected, so that typing replaces it. A name that will not do says why, and the field has the keys
// again.
import { useId, useRef, useState, type FormEvent } from 'react'
import { AlertDialogBody, AlertDialogCancel, AlertDialogDescription, AlertDialogFooter, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { FieldError } from '@/components/ui/field'
import { Input } from '@/components/ui/input'

interface Props {
  title: string
  about: string
  action: string // what its key says
  name?: string // the one it has, or one to start from
  longest: number // characters of a name
  problem?(name: string): string | null // why a name will not do
  onName(name: string): void | Promise<unknown> // the reason that it fails for is said under the field
  onDone(): void
}

export function NameForm({ title, about, action, name: first = '', longest, problem, onName, onDone }: Props) {
  const id = useId()
  const field = useRef<HTMLInputElement>(null)
  const [name, setName] = useState(first)
  const [wrong, setWrong] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const refuse = (why: string) => {
    setWrong(why)
    field.current?.focus()
  }
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    const why = problem?.(name)
    if (why) return refuse(why)
    setBusy(true)
    try {
      await onName(name.trim())
      onDone()
    } catch (error) {
      setBusy(false)
      refuse(error instanceof Error ? error.message : String(error))
    }
  }
  return (
    <form onSubmit={(event) => void submit(event)} className="contents">
      <AlertDialogBody>
        <AlertDialogTitle>{title}</AlertDialogTitle>
        <AlertDialogDescription>{about}</AlertDialogDescription>
        <label className="label-small text-muted-foreground" htmlFor={id}>
          Name
        </label>
        <Input
          ref={field}
          id={id}
          value={name}
          maxLength={longest}
          aria-invalid={wrong ? true : undefined}
          aria-describedby={wrong ? `${id}-wrong` : undefined}
          onFocus={(event) => event.target.select()}
          onChange={(event) => {
            setName(event.target.value)
            setWrong(null)
          }}
        />
        {wrong && <FieldError id={`${id}-wrong`}>{wrong}</FieldError>}
      </AlertDialogBody>
      <AlertDialogFooter>
        <span className="flex-1" />
        <AlertDialogCancel>Cancel</AlertDialogCancel>
        <Button type="submit" aria-busy={busy || undefined}>
          {action}
        </Button>
      </AlertDialogFooter>
    </form>
  )
}

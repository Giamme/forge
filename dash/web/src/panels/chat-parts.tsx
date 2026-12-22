// A chat's parts: the composer (a box that grows as you write, Enter sends, Shift+Enter starts a new line;
// a picture is pasted, dropped or picked where the chat takes them), and the chips in it that pick the
// repository and the model to talk with.
import { useEffect, useId, useLayoutEffect, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent, type ReactNode } from 'react'
import { Spec } from '@/components/forge/spec'
import { FolderPicker } from '@/components/folder-picker'
import { Icon } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { MAX_MESSAGE, validSpec } from '@/lib/chats'
import { repoName } from '@/lib/forge'
import { useRepos } from '@/lib/plans'
import { cn } from '@/lib/utils'

const MAX_HEIGHT = 240 // px: past this the box scrolls
const PICTURES = 'image/png,image/jpeg,image/webp,image/gif'

const picturesIn = (files: FileList | null | undefined) => [...(files ?? [])].filter((f) => PICTURES.split(',').includes(f.type))

// fit gives the box the height of its text. A box in a tab behind another has no width to measure at: it
// keeps the height of its rows until it is shown.
function fit(element: HTMLTextAreaElement) {
  element.style.height = 'auto'
  if (element.clientWidth > 0) element.style.height = `${Math.min(MAX_HEIGHT, element.scrollHeight)}px`
}

export function Composer({
  value,
  onChange,
  onSend,
  onStop,
  busy = false,
  disabled = false,
  placeholder,
  label,
  chips,
  extra,
  autoFocus = false,
  minRows = 2,
  above,
  attach,
  onPictures,
  focus = 0,
}: {
  value: string
  onChange: (text: string) => void
  onSend: () => void
  onStop?: () => void
  busy?: boolean // the model is answering: the send key stops it
  disabled?: boolean
  placeholder: string
  label: string
  chips?: ReactNode // left of the send key: the repository and the model
  extra?: ReactNode // another action beside the send key
  autoFocus?: boolean
  minRows?: number
  above?: ReactNode // over the text: what the message is about, its pictures
  attach?: ReactNode // beside the picture key: the extensions' keys that attach something
  onPictures?: (files: File[]) => void // the chat takes pictures
  focus?: number // the box takes the keys each time this counts up
}) {
  const box = useRef<HTMLTextAreaElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  useEffect(() => {
    if (focus > 0) box.current?.focus()
  }, [focus])
  useLayoutEffect(() => {
    if (box.current) fit(box.current)
  }, [value])
  // Its width comes when its tab is first shown, and changes with the panel: the text wraps anew.
  useEffect(() => {
    const element = box.current
    if (!element || typeof ResizeObserver === 'undefined') return
    let width = element.clientWidth
    const observer = new ResizeObserver(() => {
      if (element.clientWidth === width) return
      width = element.clientWidth
      fit(element)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const ready = value.trim() !== '' && value.length <= MAX_MESSAGE && !disabled && !busy
  const keyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.shiftKey || event.altKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    if (ready) onSend()
  }
  const takes = !!onPictures && !disabled
  const paste = (event: ClipboardEvent) => {
    const files = takes ? picturesIn(event.clipboardData.files) : []
    if (!files.length) return
    event.preventDefault()
    onPictures?.(files)
  }
  const drop = (event: DragEvent) => {
    setOver(false)
    const files = takes ? picturesIn(event.dataTransfer.files) : []
    if (!files.length) return
    event.preventDefault()
    onPictures?.(files)
  }
  return (
    <div
      data-slot="composer"
      data-focus-ring="within"
      onDragOver={(event) => {
        if (!takes || !event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
      className={cn(
        'flex flex-col rounded-panel border border-rule-2 bg-field has-[textarea:disabled]:opacity-70 has-[textarea:focus-visible]:border-route has-[textarea:focus-visible]:ring-2 has-[textarea:focus-visible]:ring-route/30',
        over && 'border-route bg-key-hover',
      )}
    >
      {above}
      <textarea
        ref={box}
        aria-label={label}
        rows={minRows}
        autoFocus={autoFocus}
        disabled={disabled}
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={keyDown}
        onPaste={paste}
        className="max-h-[240px] min-h-0 w-full resize-none border-0 bg-transparent px-3 pt-2.5 pb-1 text-[14px] leading-[1.45] text-ink outline-none placeholder:text-muted-foreground"
      />
      <div className="flex min-w-0 items-center gap-1.5 px-2 pb-2">
        {onPictures && (
          <>
            <Button size="icon-sm" variant="ghost" aria-label="Attach pictures" title="Attach pictures (or paste them)" disabled={disabled} onClick={() => file.current?.click()}>
              <Icon name="kit:image-plus" size={15} />
            </Button>
            <input
              ref={file}
              type="file"
              accept={PICTURES}
              multiple
              hidden
              aria-label="Pictures"
              onChange={(event) => {
                const files = picturesIn(event.target.files)
                event.target.value = ''
                if (files.length) onPictures(files)
              }}
            />
          </>
        )}
        {attach}
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">{chips}</div>
        {value.length > MAX_MESSAGE && <span className="mono-meta text-alert-ink">{value.length - MAX_MESSAGE} over</span>}
        {extra}
        {busy && onStop ? (
          <Button size="icon-lg" variant="outline" aria-label="Stop the answer" title="Stop the answer" onClick={onStop} className="rounded-full">
            <span aria-hidden="true" className="size-2.5 rounded-[2px] bg-ink" />
          </Button>
        ) : (
          <Button size="icon-lg" aria-label="Send" title="Send (Enter)" disabled={!ready} onClick={onSend} className="rounded-full">
            <Icon name="arrow" size={14} className="-rotate-90" />
          </Button>
        )}
      </div>
    </div>
  )
}

const chip =
  'inline-flex h-key-small max-w-[260px] min-w-0 items-center gap-1.5 rounded-full border border-rule bg-transparent px-2 text-[12px] text-ink-2 hover:bg-key-hover hover:text-ink data-popup-open:bg-key-hover'

// ModelChip shows the model the chat talks with, and picks another: one forge's profiles route, or any spec.
export function ModelChip({ model, models, onPick, disabled }: { model: string; models: string[]; onPick: (spec: string) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState('')
  const id = useId()
  const pick = (spec: string) => {
    onPick(spec)
    setOpen(false)
    setTyped('')
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className={chip} disabled={disabled} title={model ? `The model: ${model}` : undefined}>
        <Icon name="sparkle" size={12} />
        {model ? (
          <>
            <span className="sr-only">Model </span>
            <Spec spec={model} />
          </>
        ) : (
          <span>Pick a model</span>
        )}
        <Icon name="chev-d" size={11} />
      </PopoverTrigger>
      <PopoverContent align="start" side="top" className="w-64 gap-1 p-2">
        <PopoverTitle className="px-1 pb-1">Talk with</PopoverTitle>
        {models.length === 0 && <p className="m-0 px-1 text-[12px] text-muted-foreground">forge&apos;s profiles name no model: type one below.</p>}
        {models.map((spec) => (
          <button
            key={spec}
            type="button"
            aria-pressed={spec === model}
            onClick={() => pick(spec)}
            className="flex items-center gap-2 rounded-small px-1.5 py-1 text-left hover:bg-key-hover aria-pressed:bg-key-hover"
          >
            <Spec spec={spec} />
            <span className="flex-1" />
            {spec === model && <Icon name="check" size={12} />}
          </button>
        ))}
        <form
          className="mt-1 flex items-center gap-1.5 border-t border-rule pt-2"
          onSubmit={(event) => {
            event.preventDefault()
            if (validSpec(typed)) pick(typed.trim())
          }}
        >
          <label htmlFor={`${id}-spec`} className="sr-only">
            Another model
          </label>
          <Input id={`${id}-spec`} className="h-key-small flex-1 font-mono text-[12px]" placeholder="alias:effort:harness" value={typed} onChange={(event) => setTyped(event.target.value)} />
          <Button type="submit" size="sm" variant="outline" disabled={!validSpec(typed)}>
            Use
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  )
}

// RepoChip shows the repository the chat is about, and picks another: one a run worked in, or any folder.
export function RepoChip({ repo, onPick, fixed = false }: { repo: string; onPick?: (path: string) => void; fixed?: boolean }) {
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState('')
  const [browsing, setBrowsing] = useState(false)
  const repos = useRepos(repo)
  const id = useId()
  const label = repo ? repoName(repo) : 'Pick a repository'
  if (fixed || !onPick) {
    return (
      <span className={cn(chip, 'hover:bg-transparent hover:text-ink-2')} title={repo}>
        <Icon name="folder" size={12} />
        <span className="truncate">{label}</span>
      </span>
    )
  }
  const pick = (path: string) => {
    onPick(path)
    setOpen(false)
    setTyped('')
  }
  return (
    <>
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className={chip} title={repo || undefined}>
        <Icon name="folder" size={12} />
        {repo && <span className="sr-only">Repository </span>}
        <span className={cn('truncate', !repo && 'text-muted-foreground')}>{label}</span>
        <Icon name="chev-d" size={11} />
      </PopoverTrigger>
      <PopoverContent align="start" side="top" className="w-72 gap-1 p-2">
        <PopoverTitle className="px-1 pb-1">In the repository</PopoverTitle>
        {repos.map((r) => (
          <button
            key={r.path}
            type="button"
            aria-pressed={r.path === repo}
            onClick={() => pick(r.path)}
            title={r.path}
            className="flex items-center gap-2 rounded-small px-1.5 py-1 text-left text-[13px] text-ink hover:bg-key-hover aria-pressed:bg-key-hover"
          >
            <span className="truncate">{r.label}</span>
            <span className="flex-1" />
            {r.path === repo && <Icon name="check" size={12} />}
          </button>
        ))}
        <form
          className="mt-1 flex items-center gap-1.5 border-t border-rule pt-2"
          onSubmit={(event) => {
            event.preventDefault()
            if (typed.trim()) pick(typed.trim())
          }}
        >
          <label htmlFor={`${id}-folder`} className="sr-only">
            Another folder
          </label>
          <Input id={`${id}-folder`} className="h-key-small flex-1 font-mono text-[12px]" placeholder="/home/you/src/shop" value={typed} onChange={(event) => setTyped(event.target.value)} />
          <Button type="submit" size="sm" variant="outline" disabled={!typed.trim()}>
            Use
          </Button>
        </form>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="justify-start"
          onClick={() => {
            setOpen(false)
            setBrowsing(true)
          }}
        >
          <Icon name="folder" size={12} />
          Browse folders…
        </Button>
      </PopoverContent>
    </Popover>
    <FolderPicker open={browsing} onOpenChange={setBrowsing} current={repo} onPick={pick} />
    </>
  )
}

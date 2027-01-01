// A chat's parts: the composer (a box that grows as you write, Enter sends, Shift+Enter starts a new line;
// a picture is pasted, dropped or picked where the chat takes them, a text file too where its words are
// the message), and the chips in it that pick the profile and the model to talk with; repo-chips.tsx has those of the
// repositories.
import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { Spec } from '@/components/forge/spec'
import { Icon } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { fieldVariants } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { WordKey } from '@/components/word-key'
import { MAX_MESSAGE } from '@/lib/chats'
import { useGrows } from '@/lib/grows'
import { bare, named, unseen } from '@/lib/hidden'
import { messageBox } from '@/lib/message-boxes'
import { hasWords } from '@/lib/pastes'
import { specWords, useProfiles } from '@/lib/plans'
import { useFileDrop } from '@/lib/use-file-drop'
import { cn } from '@/lib/utils'
import { chip } from './chip'
import { SpecFinder } from './spec-finder'
import type { usePointAt } from './use-point-at'

const PICTURES = 'image/png,image/jpeg,image/webp,image/gif'
const TEXTS = '.md,.markdown,.txt,text/plain,text/markdown'

const picturesIn = (files: Iterable<File> | null) => [...(files ?? [])].filter((f) => PICTURES.split(',').includes(f.type))
const textIn = (files: Iterable<File> | null) => [...(files ?? [])].find((f) => /^text\/(plain|markdown)$/.test(f.type) || /\.(md|markdown|txt)$/i.test(f.name))

export function Composer({
  value,
  onChange,
  onSend,
  onAlt,
  onStop,
  stops = true,
  busy = false,
  alone = false,
  disabled = false,
  placeholder,
  label,
  chips,
  extra,
  keys,
  autoFocus = false,
  minRows = 2,
  above,
  box: given,
  at,
  onPictures,
  onText,
  focus = 0,
}: {
  value: string
  onChange: (text: string) => void
  onSend: () => void
  onAlt?: () => void // Ctrl Enter, where the text has a second way to go
  onStop?: () => void
  stops?: boolean // whether there is an answer to stop yet
  busy?: boolean // the model is answering: the send key stops it
  alone?: boolean // there is nobody to send it to yet; its second way still goes
  disabled?: boolean
  placeholder: string
  label: string
  chips?: ReactNode // left of the send key: the repository and the model
  extra?: ReactNode // another action beside the send key
  keys?: ReactNode // in place of the send key: keys with names, where the text can go more than one way
  autoFocus?: boolean
  minRows?: number
  above?: ReactNode // over the text: what the message is about, its pictures
  box?: RefObject<HTMLTextAreaElement | null>
  at?: ReturnType<typeof usePointAt> // "@" in the box
  onPictures?: (files: File[]) => void // the chat takes pictures
  onText?: (file: File) => void // a text file's words are the message: a spec written elsewhere
  focus?: number // the box takes the keys each time this counts up
}) {
  const box = useGrows(value, given)
  const file = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (focus > 0) box.current?.focus()
  }, [box, focus])
  const ready = value.trim() !== '' && value.length <= MAX_MESSAGE && !disabled && !busy
  const sends = ready && !alone
  const hidden = useMemo(() => unseen(value), [value])
  const keyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    at?.onKeyDown(event)
    if (event.defaultPrevented || event.key !== 'Enter' || event.shiftKey || event.altKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    if (!ready) return
    if (onAlt && (event.ctrlKey || event.metaKey)) onAlt()
    else if (sends) onSend()
  }
  const takes = !!(onPictures || onText) && !disabled
  const paste = (event: ClipboardEvent) => {
    const files = takes && onPictures ? picturesIn(event.clipboardData.files) : []
    // The cells of a table bring a picture of themselves along, and words are what this box is for.
    if (!files.length || hasWords(window, event.clipboardData.getData('text/html'))) return
    event.preventDefault()
    onPictures?.(files)
  }
  const take = (given: Iterable<File>) => {
    const files = onPictures ? picturesIn(given) : []
    const text = files.length ? undefined : textIn(given)
    if (files.length) onPictures?.(files)
    else if (text) onText?.(text)
  }
  const { over, place } = useFileDrop(
    (types) => takes && types.includes('Files'),
    (dropped) => take(dropped),
  )
  return (
    <div
      ref={messageBox}
      data-slot="composer"
      data-focus-ring="within"
      {...place}
      className={cn(
        '@container/composer flex flex-col rounded-panel border border-rule-2 bg-field has-[textarea:disabled]:opacity-70 has-[textarea:focus-visible]:border-route has-[textarea:focus-visible]:ring-2 has-[textarea:focus-visible]:ring-route/30',
        over && 'border-route bg-key-hover',
      )}
    >
      {above}
      <div className="relative flex min-h-0 flex-col">
        {at?.behind}
        <textarea
          ref={box}
          aria-label={label}
          {...at?.field}
          rows={minRows}
          autoFocus={autoFocus}
          disabled={disabled}
          placeholder={placeholder}
          value={value}
          onChange={(event) => {
            onChange(event.target.value)
            at?.look(event.target, true)
          }}
          onSelect={(event) => at?.look(event.currentTarget, false)}
          onBlur={at?.onBlur}
          onKeyDown={keyDown}
          onPaste={paste}
          className="relative max-h-[240px] min-h-0 w-full resize-none border-0 bg-transparent px-3 pt-2.5 pb-1 text-[14px] leading-[1.45] text-ink outline-none placeholder:text-muted-foreground"
        />
      </div>
      {hidden.length > 0 && (
        <p role="status" className="m-0 flex items-start gap-2 px-3 pb-2 text-body text-warn-ink">
          <Icon name="eye" size={14} className="mt-[3px] flex-none" />
          <span>
            Some letters in this text do not show: {named(hidden)}. A model reads them all the same.{' '}
            <WordKey
              onClick={() => {
                box.current?.focus()
                onChange(bare(value))
              }}
            >
              Take them out
            </WordKey>
          </span>
        </p>
      )}
      {/* Keys with names go below the chips where one line has no room for both; the chips break into lines beside a
          round one alone, which stays in its corner. */}
      <div className={cn('flex min-w-0 items-end gap-1.5 px-2 pb-2', (keys || extra) && 'flex-wrap justify-end')}>
        <div className={cn('flex min-w-0 flex-wrap items-center gap-1', keys || extra ? 'flex-auto' : 'flex-1')}>
          {/* What goes with the words. */}
          <span className="inline-flex flex-none items-center empty:hidden">
            {(onPictures || onText) && (
              <>
                <Button size="icon-sm" variant="ghost" aria-label={onText ? 'Attach pictures or a text' : 'Attach pictures'} title={onText ? 'Attach pictures, or write what a text file says' : 'Attach pictures (or paste them)'} disabled={disabled} onClick={() => file.current?.click()}>
                  <Icon name="kit:image-plus" size={15} />
                </Button>
                <input
                  ref={file}
                  type="file"
                  accept={[onPictures && PICTURES, onText && TEXTS].filter(Boolean).join(',')}
                  multiple={!!onPictures}
                  hidden
                  aria-label={onText ? 'Pictures or a text' : 'Pictures'}
                  onChange={(event) => {
                    const chosen = [...(event.target.files ?? [])]
                    event.target.value = ''
                    take(chosen)
                  }}
                />
              </>
            )}
            {at?.key}
          </span>
          {chips}
        </div>
        {value.length > MAX_MESSAGE && <span className="self-center mono-meta text-alert-ink">{value.length - MAX_MESSAGE} over</span>}
        {extra}
        {keys ?? (busy && onStop ? (
          <Button
            size="icon"
            variant="outline"
            aria-label="Stop the answer"
            title="Stop the answer"
            disabled={!stops}
            onClick={() => {
              // The key gives way to Send: the keys go to what is written next.
              box.current?.focus()
              onStop()
            }}
            className="rounded-full"
          >
            <span aria-hidden="true" className="size-2.5 rounded-[2px] bg-ink" />
          </Button>
        ) : (
          <Button
            size="icon"
            aria-label="Send"
            title="Send (Enter)"
            disabled={!sends}
            onClick={() => {
              // And to Stop, which one press too many must not reach.
              box.current?.focus()
              onSend()
            }}
            className="rounded-full"
          >
            <Icon name="arrow" size={14} className="-rotate-90" />
          </Button>
        ))}
      </div>
    </div>
  )
}

// ProfileChip shows the profile a goal is planned with, which says what model plans, writes and reviews, and picks another.
// It is there only where that is not the default one, which goes without saying. With no default one and no routing in forge's
// own settings, forge would stop before the plan's table: the chip asks for one.
export function ProfileChip({ profile, onPick, disabled }: { profile: string; onPick: (name: string) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false)
  const profiles = useProfiles()
  const rows = profiles.value ?? []
  const standard = rows.find((p) => p.default)
  const missing = profiles.value !== undefined && !profile && (!!profiles.stops || (!standard && !profiles.routed))
  if (!profile && !missing && !open) return null
  const label = profile || (missing ? 'Pick a profile' : standard?.name || (profiles.routed ? 'forge config' : 'Default'))
  const pick = (name: string) => {
    onPick(name)
    setOpen(false)
  }
  const row = 'flex min-h-7 items-center gap-2 rounded-small px-1.5 py-1 text-left text-[13px] text-ink hover:bg-key-hover aria-pressed:bg-key-hover'
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className={cn(chip, missing && 'border-warn-ink text-warn-ink')} disabled={disabled} title="The profile: which model plans, writes and reviews">
        <Icon name="sliders" size={12} />
        {!missing && <span className="sr-only">Profile </span>}
        <span className="truncate">{label}</span>
        <Icon name="chev-d" size={11} />
      </PopoverTrigger>
      <PopoverContent align="start" side="top" className="w-72 gap-1 p-2">
        <PopoverTitle className="px-1 pb-1">Plan with the profile</PopoverTitle>
        {rows.length === 0 && (
          <p className="m-0 px-1 pb-1 text-[12px] text-muted-foreground">
            {profiles.error ? "forge's profiles could not be read." : 'forge has no profile yet: one says which model plans, writes and reviews.'}
          </p>
        )}
        {profiles.stops && <p className="m-0 px-1 pb-1 text-[12px] text-warn-ink">{profiles.stops}</p>}
        {profiles.routed && !standard && (
          <button type="button" aria-pressed={profile === ''} onClick={() => pick('')} className={row}>
            <span className="truncate">None: forge config routes the models</span>
            <span className="flex-1" />
            {profile === '' && <Icon name="check" size={12} />}
          </button>
        )}
        {rows.map((p) => {
          const picked = p.name === (profile || standard?.name)
          return (
            <button key={p.name} type="button" disabled={p.odd} aria-pressed={picked} onClick={() => pick(p.default ? '' : p.name)} className={cn(row, p.odd && 'pointer-events-none text-muted-foreground')}>
              <span className="min-w-0 truncate">{p.odd ? `${p.name} (cannot be used)` : p.name}</span>
              {p.default && <span className="mono-meta text-muted-foreground">default</span>}
              <span className="flex-1" />
              {p.routing?.planner && <Spec spec={p.routing.planner} />}
              <span className="inline-flex w-3 flex-none">{picked && <Icon name="check" size={12} />}</span>
            </button>
          )
        })}
        <a href="#/library/models/profiles" onClick={() => setOpen(false)} className="mt-1 border-t border-rule px-1.5 pt-2 text-[12px] text-ink-2 no-underline hover:text-ink-strong hover:underline">
          {rows.length ? 'See and change the profiles' : 'Make a profile'}
        </a>
      </PopoverContent>
    </Popover>
  )
}

// ModelChip shows the model the chat talks with, and picks another (spec-finder.tsx). reading: the profiles, and with
// them the model that stands in, are on their way.
export function ModelChip({ model, models, reading, onPick, disabled }: { model: string; models: string[]; reading?: boolean; onPick: (spec: string) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      {/* While the profiles are read it is as wide as with a model's name in it, so that the keys beside it stay. */}
      <PopoverTrigger className={cn(chip, reading && !model && 'w-[117px]')} disabled={disabled} title={model ? `The model you talk with: ${model}` : undefined}>
        <Icon name="sparkle" size={12} />
        {model ? (
          <>
            <span className="sr-only">Model </span>
            <span className="inline-flex min-w-0 overflow-hidden">
              <Spec spec={model} />
            </span>
          </>
        ) : (
          <span>{reading ? 'Model' : 'Pick a model'}</span>
        )}
        <Icon name="chev-d" size={11} className={cn(reading && !model && 'ml-auto')} />
      </PopoverTrigger>
      <PopoverContent align="start" side="top" className="w-88 gap-1 p-2">
        <PopoverTitle className="sr-only">Talk with</PopoverTitle>
        <SpecFinder
          picked={model}
          models={models}
          onPick={(spec, stay) => {
            onPick(spec)
            if (!stay) setOpen(false)
          }}
        />
      </PopoverContent>
    </Popover>
  )
}

// SpecField is a setting that names a model: the one that stands in until another is picked (''), a
// profile's, whose says which. With required, nothing stands in when that one is not known: pick one.
export function SpecField({
  id,
  label,
  value,
  standard,
  whose = "the profile's",
  required = false,
  models,
  onPick,
}: {
  id?: string
  label: string
  value: string
  standard: string
  whose?: string
  required?: boolean
  models: string[]
  onPick: (spec: string) => void
}) {
  const [open, setOpen] = useState(false)
  const Whose = whose.charAt(0).toUpperCase() + whose.slice(1)
  const nothing = required ? 'Pick a model' : whose
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        id={id}
        aria-label={`${label}: ${value ? specWords(value) : standard ? `${specWords(standard)}, ${whose}` : nothing}`}
        title={value || !standard ? undefined : `${Whose}, until you pick another`}
        className={cn(fieldVariants(), 'flex w-full min-w-0 cursor-pointer items-center gap-2 pr-2 text-left transition-[border-color,box-shadow,background-color] not-disabled:hover:bg-key-hover data-popup-open:bg-key-hover')}
      >
        {value || standard ? <Spec spec={value || standard} /> : <span className="text-muted-foreground">{nothing}</span>}
        <span className="flex-1" />
        <Icon name="chev-d" size={12} className="flex-none text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-88 gap-1 p-2">
        <PopoverTitle className="px-1 pb-1">{label}</PopoverTitle>
        <SpecFinder
          picked={value}
          standard={standard}
          models={models}
          none={
            required && !standard ? undefined : (
              <>
                <span className="text-[13px] text-ink">{Whose}</span>
                {standard && <Spec spec={standard} />}
              </>
            )
          }
          onPick={(spec, stay) => {
            onPick(spec)
            if (!stay) setOpen(false)
          }}
        />
      </PopoverContent>
    </Popover>
  )
}

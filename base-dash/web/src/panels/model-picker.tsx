// Picking a model: what can be picked is what this machine can run, and the arrow keys go through it while the filter is
// typed. ModelsHere are the models of one place in a profile (New profile, and changing one): each stands as a chip, its
// model, its effort and a key that takes it out. Pressing the model gives another in its place, pressing the effort
// another effort. PickModel is a key on its own, for wherever else a model is asked for.
import { useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { Icon } from '@/components/icons'
import { Problem } from '@/components/problem'
import { Reading } from '@/components/say'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { keysIn } from '@/lib/dialog-keys'
import { useModels } from '@/lib/model-scan'
import { useOptionKeys } from '@/lib/option-keys'
import { choicesOf, effortsOf, specOf, startEffort, usableHere, whyNot, withEffort, type Choice, type ModelScan } from '@/lib/profile-draft'
import { cn } from '@/lib/utils'

// A part of a chip is a key as high as the chip, so that a finger or an unsteady hand gets it too.
const part = '-my-px inline-flex cursor-pointer items-center self-stretch rounded-small px-1.5 outline-none hover:bg-key-hover hover:text-ink-strong focus-visible:ring-2 focus-visible:ring-route'

type FinalFocus = ComponentProps<typeof PopoverContent>['finalFocus']

// ModelsHere is one place's models. one holds a single model: picking gives another in its place.
export function ModelsHere({
  label,
  specs,
  scan,
  choices,
  one = false,
  onChange,
}: {
  label: string
  specs: string[]
  scan: ModelScan | null | undefined
  choices: Choice[]
  one?: boolean
  onChange: (next: string[]) => void
}) {
  const home = useRef<HTMLDivElement>(null)
  const instead = (old: string, spec: string) => onChange([...new Set(specs.map((s) => (s === old ? spec : s)))])
  // The last chip goes with its key: somebody without a mouse goes on from the one that adds a model.
  const takeOut = (at: number) => {
    flushSync(() => onChange(specs.filter((_, n) => n !== at)))
    if (at === specs.length - 1) [...(home.current?.querySelectorAll('button') ?? [])].at(-1)?.focus()
  }
  return (
    <div ref={home} role="group" aria-label={label} className="flex flex-wrap items-center gap-1">
      {/* A chip stays the same one as its model or its effort changes: the key that was pressed keeps the keys. */}
      {specs.map((spec, at) => {
        const [alias, effort, harness] = spec.split(':')
        const here = usableHere(spec, scan)
        const efforts = effortsOf(spec, choices)
        return (
          <span
            key={at}
            data-spec={spec}
            className={cn('inline-flex h-7 max-w-full items-center rounded-small border font-mono text-[12px]', here ? 'border-rule-2 text-ink' : 'border-warn-ink/50 text-warn-ink')}
            title={whyNot(spec, scan)}
          >
            <ModelPicker title={label} choices={choices} onPick={(next) => instead(spec, next)} name={`Another model than ${alias} for ${label}`} className={cn(part, 'min-w-0')}>
              <span className="truncate">{alias}</span>
              {!here && <span aria-hidden="true">*</span>}
            </ModelPicker>
            {efforts.length > 0 ? (
              <DropdownMenu>
                <DropdownMenuTrigger aria-label={`Effort of ${alias} for ${label}: ${effort || 'its own'}`} className={cn(part, 'flex-none gap-0.5 text-ink-2')}>
                  {effort || 'effort'}
                  <Icon name="chev-d" size={10} />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  <DropdownMenuRadioGroup value={effort ?? ''} onValueChange={(next) => instead(spec, withEffort(spec, String(next)))}>
                    {efforts.map((e) => (
                      <DropdownMenuRadioItem key={e} value={e} closeOnClick className="font-mono text-[12px]">
                        {e}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              effort && <span className="flex-none px-1.5 text-ink-2">{effort}</span>
            )}
            {harness && <span className="flex-none pr-1 text-muted-foreground">on {harness}</span>}
            <button type="button" aria-label={`Remove ${alias} from ${label}`} onClick={() => takeOut(at)} className={cn(part, 'w-7 flex-none justify-center px-0 text-muted-foreground')}>
              <Icon name="close" size={11} />
            </button>
          </span>
        )
      })}
      {(!one || specs.length === 0) && (
        <ModelPicker
          title={label}
          choices={choices}
          onPick={(spec) => onChange(one ? [spec] : [...new Set([...specs, spec])])}
          finalFocus={one ? () => keysIn(home.current) : undefined}
          name={`${specs.length ? 'Add a model to' : 'Pick a model for'} ${label}`}
          className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-small px-1.5 text-[12px] text-ink-2 outline-none hover:bg-key-hover hover:text-ink-strong focus-visible:ring-2 focus-visible:ring-route disabled:cursor-default disabled:opacity-50"
        >
          <Icon name="plus" size={11} />
          {specs.length ? 'Add' : 'Pick'}
        </ModelPicker>
      )}
    </div>
  )
}

// PickModel is a key that asks for one model: label says what for, over the list, and children what the key says. onPick
// gets it as forge names it, at a middle effort: sol:medium, or sol:medium:opencode when only opencode has it here. The
// models are read when it opens. finalFocus says what has the keys afterwards where this one goes with the pick.
export function PickModel({ label, onPick, finalFocus, ...key }: { label: string; onPick: (spec: string) => void; finalFocus?: FinalFocus } & Omit<ComponentProps<typeof Button>, 'onClick'>) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button size="sm" variant="outline" {...key} />} />
      <PopoverContent align="start" className="w-96 gap-2 p-2" finalFocus={finalFocus}>
        <PopoverTitle className="px-1">{label}</PopoverTitle>
        <ModelsOfMachine
          onPick={(choice) => {
            setOpen(false)
            onPick(specOf(choice, startEffort(choice)))
          }}
        />
      </PopoverContent>
    </Popover>
  )
}

function ModelsOfMachine({ onPick }: { onPick: (choice: Choice) => void }) {
  const { scan, error, again } = useModels()
  const choices = choicesOf(scan)
  if (choices.length) return <ModelList choices={choices} onPick={onPick} />
  if (scan) return <p className="m-0 px-1 pb-1 text-body text-ink-2">No model runs on this machine yet: install a harness first, in the Library.</p>
  if (!error)
    return (
      <Reading what="the models of this machine" className="px-1 pt-0 pb-1" />
    )
  return (
    <div className="flex flex-col items-start gap-2 px-1 pb-1">
      <Problem text={`The models could not be read: ${error}`} />
      <Button size="sm" variant="outline" onClick={again}>
        Try again
      </Button>
    </div>
  )
}

function ModelPicker({
  title,
  name,
  choices,
  onPick,
  finalFocus,
  className,
  children,
}: {
  title: string
  name: string
  choices: Choice[]
  onPick: (spec: string) => void
  finalFocus?: FinalFocus
  className: string
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger disabled={choices.length === 0} aria-label={name} className={className}>
        {children}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-96 gap-2 p-2" finalFocus={finalFocus}>
        <PopoverTitle className="px-1">{title}</PopoverTitle>
        <ModelList
          choices={choices}
          onPick={(choice) => {
            onPick(specOf(choice, startEffort(choice)))
            setOpen(false)
          }}
        />
      </PopoverContent>
    </Popover>
  )
}

function ModelList({ choices, onPick }: { choices: Choice[]; onPick: (choice: Choice) => void }) {
  const [text, setText] = useState('')
  const [latest, setLatest] = useState(true)
  const words = text.toLowerCase().split(/\s+/).filter(Boolean)
  const matched = choices.filter((c) => {
    const hay = [c.alias, c.model, c.name, c.family, c.harness].filter(Boolean).join(' ').toLowerCase()
    return words.every((w) => hay.includes(w))
  })
  const shown = latest ? matched.filter((c) => !c.older) : matched
  const older = matched.length - shown.length
  const keys = useOptionKeys({ count: shown.length, first: true, onPick: (at) => onPick(shown[at]) })
  return (
    <>
      <div className="relative flex items-center">
        <Icon name="search" size={12} className="pointer-events-none absolute left-2 text-muted-foreground" />
        <Input
          autoFocus
          size="sm"
          spellCheck={false}
          aria-label="Filter models"
          placeholder="Name, family or harness"
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            keys.again()
          }}
          className="w-full pl-6"
          {...keys.field}
        />
      </div>
      {shown.length > 0 ? (
        <div {...keys.list} aria-label="Models on this machine" className="flex max-h-72 flex-col overflow-auto">
          {shown.map((choice, n) => (
            <div key={choice.key} {...keys.option(n)} className="cursor-pointer rounded-small px-1.5 py-1 hover:bg-key-hover aria-selected:bg-key-hover">
              <span className="block truncate font-mono text-[12px] text-ink-strong">{choice.alias}</span>
              <span className="block truncate mono-meta text-muted-foreground">
                {choice.alias === choice.model ? (choice.name ?? choice.family ?? '') : choice.model}
                {` on ${choice.harness}`}
                {choice.older ? ' · older' : ''}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <p className="m-0 px-1.5 text-[12px] text-muted-foreground">No model matches.</p>
      )}
      {older > 0 && (
        <button type="button" onClick={() => setLatest(false)} className="min-h-7 cursor-pointer self-start rounded-small px-1.5 py-1 text-left text-[12px] text-ink-2 outline-none hover:bg-key-hover focus-visible:ring-2 focus-visible:ring-route">
          {`Show ${older} older ${older === 1 ? 'version' : 'versions'}`}
        </button>
      )}
    </>
  )
}

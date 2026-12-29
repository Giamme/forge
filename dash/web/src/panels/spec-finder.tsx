// SpecFinder is what a model is picked from, at an effort, wherever a talk or a setting takes one: those that forge's
// profiles name come first, then the others that run on this machine. What is typed finds one by its name, its family or
// its harness, and an effort typed with it picks that one ("opus high"). The keys under the list give the model that the
// arrow keys are on, or else the one picked now, another effort. Any other model can be written out as forge names it.
import { useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { Spec } from '@/components/forge/spec'
import { Icon } from '@/components/icons'
import { Problem } from '@/components/problem'
import { Reading } from '@/components/say'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { specWithEffort } from '@/lib/chats'
import { useModels } from '@/lib/model-scan'
import { findModels, writtenModel, type Found } from '@/lib/model-search'
import { useOptionKeys } from '@/lib/option-keys'
import { choicesOf, effortsOf, withEffort } from '@/lib/profile-draft'
import { cn } from '@/lib/utils'

const ROW = 'flex min-h-7 flex-none cursor-pointer items-center gap-2 rounded-small px-1.5 py-1 text-left text-[13px] text-ink hover:bg-key-hover aria-selected:bg-key-hover'

const same = (a: string, b: string) => specWithEffort(a) === specWithEffort(b)

function PickedNow() {
  return (
    <>
      <Icon name="check" size={12} className="flex-none" />
      <span className="sr-only">, picked now</span>
    </>
  )
}

export interface SpecFinderProps {
  picked: string // '' while the one that stands in does (none)
  models: string[] // the specs of forge's profiles
  none?: ReactNode // what an option says that picks nothing: the one that stands in then
  standard?: string // its spec
  onPick: (spec: string) => void
}

export function SpecFinder({ picked, models, none, standard = '', onPick }: SpecFinderProps) {
  const { scan, error, again } = useModels()
  const [typed, setTyped] = useState('')
  const [older, setOlder] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  const id = useId()
  const here = useMemo(() => ({ choices: choicesOf(scan), scan }), [scan])
  const reading = !scan && !error
  const words = typed.trim()

  const routed = !picked || models.some((spec) => same(spec, picked)) ? models : [picked, ...models]
  const all = findModels('', routed, here)
  const newest = older ? all : all.filter((one) => !one.older)
  const matching = words ? findModels(words, routed, here) : newest
  const written = words && !matching.length && !reading ? writtenModel(words, here) : null
  const found = written ? [written] : matching
  const lead = none && !words ? 1 : 0 // the option that picks nothing comes before the others
  const count = lead + found.length
  const keys = useOptionKeys({ count, first: words !== '', onPick: (at) => onPick(at < lead ? '' : found[at - lead].spec) })

  // With words the best comes first, whoever names it.
  const others = words ? found.length : found.filter((one) => one.routed).length
  const option = (one: Found, n: number) => (
    <div key={one.spec} {...keys.option(lead + n)} title={one.spec} className={ROW}>
      {one === written && 'Use'}
      <span className="flex max-w-[62%] flex-none">
        <Spec spec={one.spec} />
      </span>
      <span className={cn('min-w-0 flex-1 truncate mono-meta', one.missing ? 'text-warn-ink' : 'text-muted-foreground')}>{one.about}</span>
      {picked !== '' && same(one.spec, picked) && <PickedNow />}
    </div>
  )

  const on = (keys.at >= lead ? found[keys.at - lead].spec : keys.at < 0 && picked) || standard
  const [alias, effort] = on.split(':')
  const efforts = effortsOf(on, here.choices)
  // As high as with all of them in it, and from the start as high as it gets: a list that grew or shrank would move the
  // field away from under the keys, for it often opens upwards.
  const rows = lead + newest.length + (all.length > newest.length ? 1 : 0) + (newest.some((one) => !one.routed) ? 1 : 0)
  return (
    <>
      <div className="relative flex flex-none items-center">
        <Icon name="search" size={13} className="pointer-events-none absolute left-2 text-muted-foreground" />
        <Input
          ref={field}
          size="sm"
          spellCheck={false}
          aria-label="Find a model"
          placeholder="Name, effort or harness"
          value={typed}
          onChange={(event) => {
            setTyped(event.target.value)
            keys.again()
          }}
          className="w-full pl-7"
          {...keys.field}
        />
      </div>
      <div data-slot="found" className="flex min-h-14 flex-col overflow-y-auto" style={{ height: reading ? 288 : `min(288px, ${7 * rows} * var(--spacing))` }}>
        {count > 0 && (
          <div {...keys.list} aria-label="Models" className="flex flex-none flex-col">
            {lead > 0 && (
              <div {...keys.option(0)} className={ROW}>
                <span className="flex min-w-0 flex-1 items-center gap-2">{none}</span>
                {picked === '' && <PickedNow />}
              </div>
            )}
            {found.slice(0, others).map(option)}
            {others < found.length && (
              <div role="group" aria-labelledby={`${id}-others`} className="flex flex-col">
                <div id={`${id}-others`} className="flex min-h-7 items-end px-1.5 pb-1 label-small text-muted-foreground">
                  Also on this machine
                </div>
                {found.slice(others).map((one, n) => option(one, others + n))}
              </div>
            )}
          </div>
        )}
        {!words && all.length > newest.length && (
          <button
            type="button"
            onClick={() => {
              setOlder(true)
              field.current?.focus()
            }}
            className="min-h-7 flex-none cursor-pointer self-start rounded-small px-1.5 py-1 text-left text-[12px] text-ink-2 outline-none hover:bg-key-hover hover:text-ink-strong focus-visible:ring-2 focus-visible:ring-route"
          >
            {`Show ${all.length - newest.length} older ${all.length - newest.length === 1 ? 'version' : 'versions'}`}
          </button>
        )}
        {reading ? (
          <Reading small what="the models of this machine" className="px-1.5 py-1.5" />
        ) : (
          count === 0 && (
            <p className="m-0 px-1.5 py-1 text-[12px] leading-[1.45] text-muted-foreground">
              {words ? 'No model here is called that. To use any other, write it as alias:effort:harness.' : 'No model runs on this machine yet: install a harness first, in the Library.'}
            </p>
          )
        )}
      </div>
      {error && !scan && (
        <div className="flex flex-none items-center gap-2 px-1.5 pt-1">
          <Problem small text={`The models of this machine could not be read: ${error}`} className="min-w-0 flex-1" />
          <Button size="sm" variant="outline" onClick={again}>
            Try again
          </Button>
        </div>
      )}
      {(reading || here.choices.some((choice) => choice.efforts.length > 0)) && (
        <div className={cn('mt-1 flex flex-none items-center gap-2 border-t border-rule pt-2', !efforts.length && 'invisible')}>
          <span id={`${id}-effort`} title={alias} className="line-clamp-2 min-w-0 flex-1 px-1.5 text-[12px] leading-[14px] break-words text-muted-foreground">
            Effort of {alias}
          </span>
          <ToggleGroup size="sm" aria-labelledby={`${id}-effort`} value={[effort ?? '']} onValueChange={([next]) => onPick(withEffort(on, next ?? effort))}>
            {(efforts.length ? efforts : ['']).map((one) => (
              <ToggleGroupItem key={one} value={one}>
                {one}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
      )}
    </>
  )
}

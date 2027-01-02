// SpecFinder is what a model is picked from, at an effort, wherever a talk or a setting takes one: those that the person wrote
// down come first, then those that forge's profiles name, then the others that run on this machine. What is typed finds one by
// its name, its family or its harness, and goes on step by step with its efforts and where it runs (lib/model-steps.ts): Tab
// writes what is suggested. A name that no list has is asked where it runs, and kept; it can be changed and deleted here. The
// keys under the list give the model that the arrow keys are on, or else the one picked now, another effort.
import { useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { Spec } from '@/components/forge/spec'
import { PickField, PickRows, type PickRow } from '@/components/pick-rows'
import { Problem } from '@/components/problem'
import { Reading } from '@/components/say'
import { Icon, type IconName } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { WordKey } from '@/components/word-key'
import { specWithEffort } from '@/lib/chats'
import { useModels } from '@/lib/model-scan'
import { effortsOn, isKnown, suggest, type Suggested } from '@/lib/model-steps'
import { writtenModel } from '@/lib/model-search'
import { useOptionKeys } from '@/lib/option-keys'
import { useOwnModels } from '@/lib/own-models'
import { choicesOf, effortsOf, withEffort } from '@/lib/profile-draft'
import { cn } from '@/lib/utils'

const same = (a: string, b: string) => specWithEffort(a) === specWithEffort(b)

const aliasOf = (spec: string) => spec.split(':')[0]

function OwnKey({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Tip label={label} side="top">
      <Button size="icon-sm" variant="ghost" aria-label={label} onClick={onPress}>
        <Icon name={icon} size={13} />
      </Button>
    </Tip>
  )
}

export interface SpecFinderProps {
  picked: string // '' while the one that stands in does (none)
  models: string[] // the specs of forge's profiles
  none?: ReactNode // what an option says that picks nothing: the one that stands in then
  standard?: string // its spec
  onPick: (spec: string, stay?: boolean) => void // stay: the list is not done with yet
}

export function SpecFinder({ picked, models, none, standard = '', onPick }: SpecFinderProps) {
  const { scan, error, again } = useModels()
  const { own: kept, keep, drop, put } = useOwnModels()
  const [typed, setTyped] = useState('')
  const [literal, setLiteral] = useState('') // the name that is taken as it is written
  const [older, setOlder] = useState(false)
  const [changing, setChanging] = useState('') // the own one that what is picked now stands in for
  const [gone, setGone] = useState<{ spec: string; own: string[]; picked: boolean } | null>(null)
  const field = useRef<HTMLInputElement>(null)
  const id = useId()
  const here = useMemo(() => ({ choices: choicesOf(scan), scan }), [scan])
  const reading = !scan && !error
  const words = typed.trim()

  const listed = models.some((spec) => same(spec, picked))
  // One that was picked before such were kept is one of them too.
  const isOwn = (spec: string) => !!scan && !isKnown(aliasOf(spec), here) && !models.some((one) => same(one, spec))
  const own = picked && isOwn(picked) && !kept.some((spec) => same(spec, picked)) ? [picked, ...kept] : kept
  const routed = !picked || listed || own.some((spec) => same(spec, picked)) ? models : [picked, ...models]
  const all = suggest('', { routed, own }, here)
  const newest = older ? all : all.filter((one) => !one.older)
  const suggested = words ? suggest(typed, { routed, own, literal }, here) : newest
  // Without the models of this machine, what is written out is taken at its word.
  const unread = words && error && !scan && !suggested.length ? writtenModel(words, here) : null
  const found: Suggested[] = unread ? [{ ...unread, about: 'as it is written' }] : suggested
  const lead = none && !words ? 1 : 0 // the option that picks nothing comes before the others
  const usual = found.findIndex((one) => one.usual)

  const write = (text: string) => {
    setTyped(text)
    setGone(null)
    keys.again()
  }
  const restart = () => {
    setChanging('')
    setLiteral('')
    write('')
  }
  const toField = () => field.current?.focus()
  const take = (one: Suggested) => {
    if (one.name) {
      setLiteral(one.name)
      write(one.next!)
      return toField()
    }
    if (isOwn(one.spec)) {
      if (changing || !kept.includes(one.spec)) keep(one.spec, changing || undefined)
    } else if (changing) drop(changing)
    if (changing && !same(changing, picked)) {
      restart()
      return toField()
    }
    onPick(one.spec)
  }
  const keys = useOptionKeys({ count: lead + found.length, first: words ? Math.max(0, usual) : false, onPick: (at) => (at < lead ? onPick('') : take(found[at - lead])) })

  const change = (spec: string) => {
    const [alias, effort, harness] = spec.split(':')
    write([alias, harness, effortsOn(harness ?? '', here).length ? effort : ''].filter(Boolean).join(' '))
    setLiteral(alias)
    setChanging(spec)
    toField()
  }
  const remove = (spec: string) => {
    const was = same(spec, picked)
    const next = none ? '' : all.find((one) => !same(one.spec, spec) && !one.missing)?.spec
    if (was && next === undefined) return // nothing else could be talked with
    setGone({ spec, own: kept, picked: was })
    drop(spec)
    if (was) onPick(next!, true)
    keys.again()
    toField()
  }
  const undo = () => {
    if (!gone) return
    put(gone.own.includes(gone.spec) ? gone.own : [...gone.own, gone.spec])
    if (gone.picked) onPick(gone.spec, true)
    setGone(null)
    toField()
  }

  const rows = [
    ...(lead ? [{ id: 'none', name: <span className="flex min-w-0 items-center gap-2">{none}</span>, picked: picked === '', pick: () => onPick('') }] : []),
    ...found.map((one): PickRow => ({
      id: one.name ? 'written' : one.spec,
      group: words && one.own && !one.group ? undefined : one.group,
      icon: one.name ? 'plus' : undefined,
      name: one.name ? `Use “${one.name}”` : <Spec spec={one.spec} />,
      about: one.missing ? <span className="text-warn-ink">{one.about}</span> : one.about,
      title: one.spec,
      quiet: !!one.name,
      picked: picked !== '' && same(one.spec, picked),
      acts: one.own
        ? [
            { icon: 'pen', label: `Change ${aliasOf(one.spec)}`, go: () => change(one.spec) },
            { icon: 'kit:trash', label: `Delete ${aliasOf(one.spec)}`, go: () => remove(one.spec) },
          ]
        : undefined,
      pick: () => take(one),
    })),
  ]
  const at = keys.at >= lead ? found[keys.at - lead] : undefined
  const next = words ? found[Math.max(0, keys.at)]?.next : undefined
  const ghost = next?.toLowerCase().startsWith(typed.toLowerCase()) ? next.slice(typed.length).trimEnd() : ''

  const on = at?.name ? '' : (at?.spec ?? (keys.at < 0 && picked ? picked : standard))
  const [alias, effort, harness] = on.split(':')
  const efforts = !on || at?.usual !== undefined ? [] : isKnown(alias, here) || !harness ? effortsOf(on, here.choices) : effortsOn(harness, here)
  const mine = own.find((spec) => same(spec, on))
  // As high as with all of them in it, and from the start as high as it gets: a list that grew or shrank would move the
  // field away from under the keys, for it often opens upwards.
  const lines = lead + newest.length + (all.length > newest.length ? 1 : 0) + new Set(newest.map((one) => one.group).filter(Boolean)).size
  return (
    <>
      <PickField
        ref={field}
        keys={keys}
        label="Find a model"
        placeholder="Name, effort or harness"
        value={typed}
        ghost={ghost}
        onChange={write}
        onKeyDown={(event) => {
          if (event.key !== 'Tab' || event.shiftKey || !next || next === typed) return
          event.preventDefault()
          write(next)
        }}
      />
      <div data-slot="found" className="flex min-h-14 flex-col overflow-y-auto" style={{ height: reading ? 288 : `min(288px, ${7 * lines} * var(--spacing))` }}>
        {rows.length > 0 && <PickRows rows={rows} keys={keys} label="Models" className="flex-none overflow-visible" />}
        {!words && all.length > newest.length && (
          <button
            type="button"
            onClick={() => {
              setOlder(true)
              toField()
            }}
            className="min-h-7 flex-none cursor-pointer self-start rounded-small px-1.5 py-1 text-left text-[12px] text-ink-2 outline-none hover:bg-key-hover hover:text-ink-strong focus-visible:ring-2 focus-visible:ring-route"
          >
            {`Show ${all.length - newest.length} older ${all.length - newest.length === 1 ? 'version' : 'versions'}`}
          </button>
        )}
        {reading ? (
          <Reading small what="the models of this machine" className="px-1.5 py-1.5" />
        ) : (
          rows.length === 0 && (
            <p className="m-0 px-1.5 py-1 text-[12px] leading-[1.45] text-muted-foreground">
              {words ? 'No model here is called that.' : 'No model runs on this machine yet: install a harness first, in the Library.'}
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
      {gone || changing ? (
        <p role="status" className="m-0 mt-1 flex min-h-9 flex-none items-center gap-2 border-t border-rule px-1.5 pt-2 text-[12px] text-muted-foreground">
          <span className="min-w-0 flex-1 truncate">
            {gone ? 'Deleted' : 'Changing'} <span className="text-ink">{aliasOf(gone?.spec ?? changing)}</span>
          </span>
          {gone ? (
            <WordKey onClick={undo}>Undo</WordKey>
          ) : (
            <WordKey
              onClick={() => {
                restart()
                toField()
              }}
            >
              Leave it as it was
            </WordKey>
          )}
        </p>
      ) : (
        (reading || mine || here.choices.some((choice) => choice.efforts.length > 0)) && (
          <div className={cn('mt-1 flex min-h-9 flex-none items-center gap-2 border-t border-rule pt-2', !efforts.length && !mine && 'invisible')}>
            <span id={`${id}-effort`} title={alias} className={cn('min-w-0 flex-1 truncate px-1.5 text-[12px] text-muted-foreground', efforts.length > 0 && mine && 'sr-only')}>
              {efforts.length || !mine ? (
                <>
                  Effort <span className="sr-only">of {alias}</span>
                </>
              ) : (
                alias
              )}
            </span>
            {(efforts.length > 0 || !mine) && (
              <ToggleGroup
                size="sm"
                className="mr-auto flex-none flex-nowrap"
                aria-labelledby={`${id}-effort`}
                value={[effort ?? '']}
                onValueChange={([next]) => {
                  const spec = withEffort(on, next ?? effort)
                  if (mine) keep(spec)
                  onPick(spec)
                }}
              >
                {(efforts.length ? efforts : ['']).map((one) => (
                  <ToggleGroupItem key={one} value={one} className={cn(efforts.length > 5 && 'px-1.5')}>
                    {one}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            )}
            {mine && (
              <span className="flex flex-none">
                <OwnKey icon="pen" label={`Change ${alias}`} onPress={() => change(mine)} />
                <OwnKey icon="kit:trash" label={`Delete ${alias}`} onPress={() => remove(mine)} />
              </span>
            )}
          </div>
        )
      )}
    </>
  )
}

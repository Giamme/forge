// The skill that an extension brings for the person's agents outside the app: its tools say what an AI in a terminal can do,
// and its skill how to do it well. It adds instructions to those agents, so the consent card says which skill, for which
// harnesses and into which folders, with all that it says to read, and a box to leave it out. The extension's page has it from
// then on: to add, to update once an update of the extension changed it, to take out. What the person has in such a folder
// stays unless they say otherwise. forge does all of it, as commands in the app's log.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Lamp, type LampState } from '@/components/forge/lamp'
import { PathWords } from '@/components/forge/path-words'
import { Shown } from '@/components/forge/shown'
import { Problem } from '@/components/problem'
import { ScrollBox, ScrollPre } from '@/components/scroll-pre'
import { AlertDialog, AlertDialogBody, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { api, RequestError } from '@/lib/api'
import { useAsk } from '@/lib/ask'
import type { CommandRequest, CommandState } from '@/lib/commands'
import {
  bringsSkill,
  holdsWords,
  outcomeOf,
  planPath,
  shortPath,
  skillRemoval,
  skillRequest,
  standOf,
  wishOf,
  type SkillPlan,
  type SkillTarget,
} from '@/lib/extension-skill'
import type { Extension } from '@/lib/extensions'
import type { Live } from '@/lib/forgedata'
import { cn } from '@/lib/utils'
import { counted, listed, sentence, whyOf } from '@/lib/words'
import { Section } from './extension-parts'
import type { SkillDesk } from './use-extension-skill'

// SkillOffer is the skill's part of the card.
export function SkillOffer({ extension: e, scope, plan: read, wanted, onWant, off }: { extension: Extension; scope: string; plan: Live<SkillPlan>; wanted: boolean; onWant: (on: boolean) => void; off?: string }) {
  const { value: plan, error } = read
  const changed = e.state === 'changed'
  if (!bringsSkill(e)) return null
  if (!plan)
    return (
      <Offer>
        <p className="m-0 text-body text-pretty text-ink-2">
          {error ? `It brings a skill for your agents, which cannot be offered now: ${sentence(error)} You can add it later, on its page under Extensions.` : 'It brings a skill for your agents. Looking where that would go…'}
        </p>
      </Offer>
    )
  const stand = standOf(plan)
  const does = wishOf(e, scope, plan)
  if (changed && !does) return null // left out before, or as it was: its own part of the page has it
  return (
    <Offer>
      {does ? (
        <label className="flex items-start gap-2.5 text-body text-pretty text-ink">
          <input type="checkbox" checked={wanted} disabled={!!off} title={off} onChange={(event) => onWant(event.target.checked)} className="mt-[3px] size-4 flex-none accent-route" />
          <span>
            <span className="font-semibold text-ink-strong">{changed ? 'Update its skill for your agents too' : 'Add its skill to your agents'}</span>{' '}
            <span className="text-ink-2">
              {changed
                ? 'They keep the one from before if you leave this out.'
                : `An AI in a terminal then knows when to use ${e.name}, and how to work with it. ${e.name} works without it too, and you can add it or take it out later, on its page under Extensions.`}
            </span>
          </span>
        </label>
      ) : (
        <p className="m-0 text-body text-pretty text-ink">{stand.there ? 'Your agents have its skill already.' : plan.targets.length ? 'It brings a skill for your agents, and there is one of that name already, which stays.' : 'It brings a skill for agents in a terminal.'}</p>
      )}
      <Folders plan={plan} />
      <Says plan={plan} differs={changed} />
      <p className="m-0 text-body text-pretty text-muted-foreground">{follows(e)}</p>
    </Offer>
  )
}

function Offer({ children }: { children: ReactNode }) {
  return (
    <section aria-label="Its skill for your agents" data-slot="skill-offer" className="flex flex-col gap-2.5 rounded-panel border border-rule-2 bg-module px-3 py-2.5">
      {children}
    </section>
  )
}

// follows says what an update of the extension does to its skill.
const follows = (e: Extension) =>
  e.source === 'built-in'
    ? 'It comes with Forge, and is kept up to date with it. A copy that you change stays as you left it.'
    : e.source === 'project'
      ? 'It goes into the repository, for its tools are there and nowhere else: git sees it. If it changes, this page shows you what is different first.'
      : 'If an update changes it, your agents keep the one you read here, until this page has shown you what is different.'

const LAMPS: Record<SkillTarget['holder'], LampState> = { none: 'off', current: 'green', stale: 'hollow-amber', changed: 'hollow-amber', hand: 'off', market: 'off', other: 'off', link: 'off' }

function Folders({ plan }: { plan: SkillPlan }) {
  return (
    <>
      {plan.targets.length > 0 && (
        <ul aria-label="Where it goes" className="m-0 flex list-none flex-col gap-1.5 p-0">
          {plan.targets.map((t) => (
            <li key={t.folder} data-holder={t.holder} className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-2 text-body text-ink">
              <Lamp className="mt-[6px]" state={LAMPS[t.holder]} decorative />
              <span className="min-w-0">
                <span className="mono-code wrap-anywhere">
                  <PathWords text={shortPath(t.folder, plan.home)} />
                </span>{' '}
                <span className="text-ink-2">
                  for {listed(t.for)}, <span className={cn(t.holder !== 'none' && t.holder !== 'current' && 'text-warn-ink')}>{holdsWords(t)}</span>
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {plan.notes.map((note) => (
        <p key={note} className="m-0 text-body text-pretty text-muted-foreground">
          {note}
        </p>
      ))}
    </>
  )
}

// Says is the skill itself: what it lets an agent do unasked, what is different in it since the copies that are there, and its
// text. A letter that nobody would see stands there by its number, for an agent reads it all the same.
function Says({ plan, differs }: { plan: SkillPlan; differs: boolean }) {
  const allows = [...new Set(plan.skills.flatMap((s) => s.allows))]
  const runs = plan.skills.flatMap((s) => s.runs)
  const different = plan.targets.find((t) => t.difference)
  return (
    <>
      {runs.length > 0 && (
        <p className="m-0 text-body text-pretty text-warn-ink">
          Claude Code runs this by itself each time an agent takes the skill up: <Codes list={runs} />
        </p>
      )}
      {allows.length > 0 && (
        <p className="m-0 text-body text-pretty text-ink-2">
          While Claude Code uses it, it does this without asking you: <Codes list={allows} />
        </p>
      )}
      {different && (
        <details open={differs}>
          <summary className="text-body text-ink-2 hover:text-ink-strong">What is different from the copy in {shortPath(different.folder, plan.home)}</summary>
          <Difference text={different.difference!} />
        </details>
      )}
      {plan.skills.map((s) => (
        <details key={s.name}>
          <summary className="text-body text-ink-2 hover:text-ink-strong">
            Read <span className="mono-code">{s.name}</span>
          </summary>
          <div className="flex flex-col gap-1.5 pt-1.5">
            <ScrollPre label={`The skill ${s.name}`} className="m-0 max-h-[420px] overflow-auto rounded-md border border-rule bg-field px-3 py-2 mono-code leading-[19px] wrap-anywhere whitespace-pre-wrap text-ink">
              <Shown text={s.text} />
            </ScrollPre>
            {s.files.length > 1 && (
              <p className="m-0 text-body text-muted-foreground">
                With {counted(s.files.length - 1, 'more file')}, read when the work comes to them: <Codes list={s.files.filter((f) => f !== 'SKILL.md')} />
              </p>
            )}
          </div>
        </details>
      ))}
    </>
  )
}

function Codes({ list }: { list: readonly string[] }) {
  return list.map((one, i) => (
    <span key={`${i}:${one}`}>
      {i > 0 && ', '}
      <code className="mono-code wrap-anywhere text-ink">
        <Shown text={one} />
      </code>
    </span>
  ))
}

function Difference({ text }: { text: string }) {
  return (
    <ScrollBox label="What is different" className="mt-1.5 max-h-[320px] overflow-auto rounded-md border border-rule bg-field py-1.5 mono-code leading-[19px]">
      {text.split('\n').map((line, i) => (
        <span key={i} className={cn('block min-h-[19px] px-3 wrap-anywhere whitespace-pre-wrap', lineTone(line))}>
          <Shown text={line} />
        </span>
      ))}
    </ScrollBox>
  )
}

// The two lines that name a file stand above its changes, and are none themselves.
function lineTone(line: string): string {
  if (/^(---|\+\+\+) /.test(line)) return 'text-muted-foreground'
  if (line.startsWith('+')) return 'bg-add text-add-ink'
  return line.startsWith('-') ? 'bg-del text-del-ink' : 'text-ink-2'
}

// SkillDone is what one of its commands did, in the confirm dialog.
export function SkillDone({ state, home }: { state: CommandState; home?: string }) {
  const outcome = outcomeOf(state)
  if (!outcome) return null
  if (!outcome.done.length && !outcome.kept.length) return <span className="text-muted-foreground">There was nothing to do.</span>
  return (
    <ul className="m-0 flex list-none flex-col gap-1 p-0">
      {outcome.done.map((folder) => (
        <li key={folder} className="mono-code wrap-anywhere text-ink">
          <PathWords text={shortPath(folder, home)} />
        </li>
      ))}
      {outcome.kept.map(({ folder, why }) => (
        <li key={folder} className="text-warn-ink">
          <span className="mono-code wrap-anywhere">
            <PathWords text={shortPath(folder, home)} />
          </span>{' '}
          {why}
        </li>
      ))}
    </ul>
  )
}

// ExtensionSkill is its part of the page of an extension that was allowed.
export function ExtensionSkill({ extension: e, scope, desk, off }: { extension: Extension; scope: string; desk: SkillDesk; off?: string }) {
  const ask = useAsk()
  const { value: plan, error } = desk.plan
  if (!bringsSkill(e) && !plan?.copies.length) return null
  const stand = plan && standOf(plan)
  const on = e.state === 'on'
  const why = off ?? (desk.busy ? 'It is being changed now.' : undefined)
  const paths = (list: readonly { folder: string }[]) => listed(list.map((t) => shortPath(t.folder, plan?.home)))
  const done = (state: CommandState) => <SkillDone state={state} home={plan?.home} />
  const add = () =>
    ask({
      title: `Add the skill of ${e.name} to your agents?`,
      text: `It is copied into ${paths(stand!.fresh)}. An agent that is at work has it from its next session on.`,
      action: 'Add it',
      request: skillRequest('install', e, scope, plan!.digest),
      summary: done,
    })
  const update = () =>
    ask({
      title: `Update the skill of ${e.name}?`,
      text: `${stand!.stale.length === 1 ? 'The copy' : 'Each copy'} in ${paths(stand!.stale)} becomes what this page shows.`,
      action: 'Update it',
      request: skillRequest('update', e, scope, plan!.digest),
      summary: done,
    })
  const replace = () =>
    ask({
      title: `Put the skill of ${e.name} in the place of what is there?`,
      text: `What ${paths([...stand!.changed, ...stand!.taken])} ${stand!.changed.length + stand!.taken.length === 1 ? 'holds' : 'hold'} now is lost.`,
      action: 'Replace',
      destructive: true,
      request: skillRequest('install', e, scope, plan!.digest, true),
      summary: done,
    })
  const remove = () => {
    const changed = plan!.copies.filter((c) => c.changed.length)
    ask({
      title: `Take the skill of ${e.name} out?`,
      text: `Your agents no longer have it: ${paths(plan!.copies)}. ${on ? `${e.name} stays on.` : ''}`,
      action: 'Remove',
      destructive: true,
      request: skillRemoval(e, scope),
      ...(changed.length
        ? { choice: { label: `Also the copy that was changed by hand, in ${paths(changed)}`, hint: 'Left out, that one stays.', apply: (_: CommandRequest, force: boolean) => skillRemoval(e, scope, force) } }
        : {}),
      summary: done,
    })
  }
  const keys = stand && (
    <>
      {on && stand.stale.length > 0 && (
        <Button size="sm" disabled={!!why} title={why} onClick={update}>
          Update it…
        </Button>
      )}
      {on && stand.fresh.length > 0 && (
        <Button size="sm" variant="outline" disabled={!!why} title={why} onClick={add}>
          {stand.there ? `Add it for ${listed(stand.fresh.flatMap((t) => t.for))}…` : 'Add to your agents…'}
        </Button>
      )}
      {on && stand.changed.length + stand.taken.length > 0 && (
        <Button size="sm" variant="ghost" disabled={!!why} title={why} onClick={replace}>
          Replace what is there…
        </Button>
      )}
      {(stand.there || stand.left.length > 0) && (
        <Button size="sm" variant="ghost" disabled={!!why} title={why} onClick={remove}>
          Take it out…
        </Button>
      )}
    </>
  )
  return (
    <Section title="Skill for your agents" slot="extension-skill" keys={keys} about={`What an AI in a terminal reads before it works with ${e.name}: when to use it, in which order, and what goes wrong. ${follows(e)}`}>
      {!plan && <p className="m-0 text-body text-ink-2">{error ? `It could not be looked at: ${sentence(error)}` : 'Looking where your agents have it…'}</p>}
      {plan && (
        <>
          <p role="status" className="m-0 text-body text-pretty text-ink">
            {desk.busy ? 'It is being changed now.' : standWords(e, plan)}
          </p>
          {stand!.left.length > 0 && <p className="m-0 text-body text-pretty text-warn-ink">{`${e.name} brings ${bringsSkill(e) ? 'that skill' : 'it'} no more: ${paths(stand!.left)}.`}</p>}
          <Folders plan={plan} />
          <Says plan={plan} differs={stand!.stale.length > 0} />
        </>
      )}
      <Problem text={desk.failure} />
    </Section>
  )
}

function standWords(e: Extension, plan: SkillPlan): string {
  const { fresh, stale, there, changed, taken, left } = standOf(plan)
  if (!there && left.length) return bringsSkill(e) ? 'Your agents have a skill of it from before.' : 'Your agents have its skill from before.'
  if (there && e.state !== 'on') return `Your agents still have it, and ${e.name} is off: it tells them of tools that are not there now.`
  if (stale.length) return 'An update changed it. Your agents have the one from before.'
  if (there && !fresh.length) return changed.length || taken.length ? 'Your agents have it, but for what is said below.' : 'Your agents have it.'
  if (there) return 'Some of your agents have it.'
  if (e.state !== 'on') return 'Your agents do not have it. You can add it once this is on.'
  if (!fresh.length && taken.length) return 'Your agents do not have it: there is another skill of its name.'
  return 'Your agents do not have it.'
}

// planNow is asked for as a key is pressed that turns an extension off or removes it, so that a list of many does not ask for each:
// what there is of its skill with the person's agents, or undefined.
async function planNow(e: Extension, scope: string): Promise<SkillPlan | undefined> {
  const plan = await api.get<SkillPlan>(planPath(e, scope)).catch((error: unknown) => {
    if (error instanceof RequestError && error.status === 404) return undefined // no extension that is known, and so no skill of it
    throw error
  })
  return plan?.copies?.length ? plan : undefined
}

// TurnOff is the key that turns an extension off. When its skill is with the person's agents it asks first: only off, and the
// skill waits there for the day it is on again, or for good, and the skill goes too.
export function TurnOff({ extension: e, scope, disabled, title, onOff, children, ...button }: {
  extension: Extension
  scope: string
  disabled?: boolean
  title?: string
  onOff: (removal?: CommandRequest) => void
  children: ReactNode
  size?: 'sm'
  variant?: 'outline' | 'ghost'
  className?: string
  'aria-label'?: string
}) {
  const [asked, setAsked] = useState<SkillPlan>()
  const [looking, setLooking] = useState(false)
  const here = useRef(true)
  useEffect(() => {
    here.current = true
    return () => void (here.current = false)
  }, [])
  const press = async () => {
    if (!bringsSkill(e)) return onOff()
    setLooking(true)
    const plan = await planNow(e, scope).catch(() => undefined) // its page says why, and it is turned off all the same
    if (!here.current) return
    setLooking(false)
    if (plan) setAsked(plan)
    else onOff()
  }
  const choose = (removal?: CommandRequest) => {
    setAsked(undefined)
    onOff(removal)
  }
  return (
    <>
      <Button {...button} disabled={disabled || looking} title={title} onClick={() => void press()}>
        {children}
      </Button>
      <AlertDialog open={!!asked} onOpenChange={(open) => !open && setAsked(undefined)}>
        <AlertDialogContent className="w-[min(520px,calc(100%-32px))]">
          <AlertDialogBody>
            <AlertDialogTitle>Turn {e.name} off, and its skill?</AlertDialogTitle>
            <AlertDialogDescription>
              Your agents have its skill. While {e.name} is off, that tells them of tools that are not there. Leave it for a short while, and take it out if this is for good: you can add it again.
            </AlertDialogDescription>
            {asked && <Copies plan={asked} />}
          </AlertDialogBody>
          <AlertDialogFooter>
            <Button onClick={() => choose(skillRemoval(e, scope))}>Turn off and take the skill out</Button>
            <Button variant="outline" onClick={() => choose()}>
              Only turn off
            </Button>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

function Copies({ plan }: { plan: SkillPlan }) {
  return (
    <ul className="m-0 flex list-none flex-col gap-1 p-0 text-body text-ink-2">
      {plan.copies.map((c) => (
        <li key={c.folder}>
          <span className="mono-code wrap-anywhere">
            <PathWords text={shortPath(c.folder, plan.home)} />
          </span>
          {c.changed.length > 0 && <span className="text-warn-ink"> was changed by hand, so it stays</span>}
        </li>
      ))}
    </ul>
  )
}

// SkillGoesToo is what the question before a removal says of the skill. onKnown hears what takes it out, or null when there is
// nothing to take: until then the removal waits, since nobody would find a copy that it left behind.
export function SkillGoesToo({ extension: e, scope, onKnown }: { extension: Extension; scope: string; onKnown: (removal: CommandRequest | null) => void }) {
  const id = useId()
  const [plan, setPlan] = useState<SkillPlan>()
  const [failure, setFailure] = useState('')
  const tell = useRef(onKnown)
  useEffect(() => {
    let current = true
    const settle = (found?: SkillPlan, why = '') => {
      if (!current) return
      setPlan(found)
      setFailure(why)
      tell.current(found || why ? skillRemoval(e, scope) : null)
    }
    planNow(e, scope).then(settle, (error: unknown) => settle(undefined, whyOf(error)))
    return () => {
      current = false
    }
  }, [e, scope])
  if (failure) return <p className="m-0 text-body text-pretty text-warn-ink">Whether your agents have its skill could not be seen: {failure} If they do, it goes too, unless it was changed by hand.</p>
  if (!plan) return null
  return (
    <div role="group" aria-labelledby={id} className="flex flex-col gap-1">
      <span id={id} className="text-body text-ink">
        Its skill goes from your agents too:
      </span>
      <Copies plan={plan} />
    </div>
  )
}

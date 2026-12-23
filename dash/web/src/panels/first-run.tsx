// FirstRun is what a run stands on, each with its state and where to settle it: a harness forge can call,
// the profile that names the models, and forge's skill for an agent in a terminal. On Home while there is
// no run yet.
import { Lamp } from '@/components/forge/lamp'
import { skillNeedsLink, useHarnesses } from '@/lib/harnesses'
import { useProfiles } from '@/lib/plans'
import { AddressLink, Section } from './home-parts'

interface Need {
  title: string
  text: string
  done: boolean
  href: string
  action: string // what settles it, or where it is once done
}

const names = (ids: string[]) => (ids.length < 2 ? ids.join('') : `${ids.slice(0, -1).join(', ')} and ${ids[ids.length - 1]}`)

function useNeeds(): Need[] | null {
  const report = useHarnesses()
  const profiles = useProfiles()
  if (!report || (!profiles.value && !profiles.error)) return null
  const here = report.harnesses.filter((found) => found.state !== 'missing')
  const unlinked = here.filter((found) => skillNeedsLink(found.skill)).map((found) => found.id)
  const profile = profiles.value?.find((p) => p.default)?.name
  return [
    {
      title: 'A harness',
      done: here.length > 0,
      text: here.length ? `${names(here.map((found) => found.id))} ${here.length === 1 ? 'is' : 'are'} installed: forge runs its agents there.` : 'forge runs its agents on codex, claude or another harness, and none is installed here.',
      ...(here.length ? { href: '#/library/harnesses/installed', action: 'See them' } : { href: '#/library/harnesses/marketplace', action: 'Install one' }),
    },
    {
      title: 'A default profile',
      done: !profiles.stops && (!!profile || profiles.routed),
      text:
        profiles.stops ??
        (profile
          ? `${profile} names the models that plan, build and review.`
          : profiles.routed
            ? "forge's settings name the models that plan, build and review."
            : profiles.value
              ? 'It names the models that plan, build and review. Pick one here, or beside the goal for a run.'
              : `forge did not say whether there is one: ${profiles.error}`),
      href: '#/library/models/profiles',
      action: profiles.stops ? 'Mend it' : profile || profiles.routed ? 'See it' : profiles.value ? 'Pick one' : 'Look again',
    },
    {
      title: 'forge in your harness',
      done: here.length > 0 && !unlinked.length,
      text: unlinked.length ? `forge's skill is not in ${names(unlinked)} yet. With it, an agent in a terminal can start a run.` : 'With its skill there, an agent in a terminal can start a run.',
      href: '#/library/harnesses/installed',
      action: unlinked.length ? 'Link it' : 'See it',
    },
  ]
}

export function FirstRun() {
  const needs = useNeeds()
  if (!needs) return null
  const left = needs.filter((need) => !need.done).length
  return (
    <Section title="What a run stands on" action={<span className="px-1 text-[12px] text-muted-foreground">{left === 0 ? 'All set' : `${left} to settle`}</span>}>
      <ul className="m-0 flex list-none flex-col p-0">
        {needs.map((need) => (
          <li key={need.title} className="flex items-start gap-2.5 border-b border-rule px-3 py-2.5 last:border-b-0">
            <Lamp state={need.done ? 'green' : 'hollow-amber'} label={need.done ? 'ready' : 'to settle'} className="mt-1.5" />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-[14px] font-semibold text-ink-strong">{need.title}</span>
              <span className="text-[13px] leading-5 text-ink-2">{need.text}</span>
            </span>
            <AddressLink href={need.href} className="mt-0.5 flex-none text-[13px] text-ink-strong underline">
              {need.action}
              <span className="sr-only">: {need.title}</span>
            </AddressLink>
          </li>
        ))}
      </ul>
    </Section>
  )
}

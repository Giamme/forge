// Home on the first day, while there is no run and no chat: what is ready of all that a run stands on, each with where to
// settle it, and how it goes. Once something ran, the widgets take its place.
import type { ReactNode } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Icon } from '@/components/icons'
import { useInstalledExtensions } from '@/lib/extensions'
import { skillNeedsLink, useHarnesses } from '@/lib/harnesses'
import { useProfiles } from '@/lib/plans'
import { useProjects } from '@/lib/projects'
import { counted, listed } from '@/lib/words'
import { AddressLink, Section, TextLink } from './home-parts'

interface Thing {
  title: string
  is: string // how it stands, in a word or two
  text?: string // to settle: what it is for, or what is wrong
  done: boolean
  href: string
  action: string // what settles it, or where it is once done
}

function useThings(): Thing[] | null {
  const report = useHarnesses()
  const profiles = useProfiles()
  const extensions = useInstalledExtensions()?.extensions
  const projects = useProjects()[0].value?.projects
  if (!report || (!profiles.value && !profiles.error)) return null
  const here = report.harnesses.filter((found) => found.state !== 'missing')
  const unlinked = here.filter((found) => skillNeedsLink(found.skill)).map((found) => found.id)
  const profile = profiles.value?.find((p) => p.default)?.name
  const on = extensions?.filter((extension) => extension.state === 'on').length ?? 0
  return [
    {
      title: here.length ? listed(here.map((found) => found.id)) : 'A harness',
      is: here.length ? 'installed' : 'none yet',
      text: here.length ? undefined : 'forge runs its agents on codex, claude or another harness.',
      done: here.length > 0,
      ...(here.length ? { href: '#/library/harnesses/installed', action: 'See them' } : { href: '#/library/harnesses/marketplace', action: 'Install one' }),
    },
    {
      title: 'A default profile',
      is: profile ?? (profiles.routed ? 'forge’s settings' : 'none yet'),
      text:
        profiles.stops ??
        (profile || profiles.routed ? undefined : profiles.value ? 'It names the models that plan, build and review.' : `forge did not say whether there is one: ${profiles.error}`),
      done: !profiles.stops && (!!profile || profiles.routed),
      href: '#/library/models/profiles',
      action: profiles.stops ? 'Mend it' : profile || profiles.routed ? 'See it' : profiles.value ? 'Pick one' : 'Look again',
    },
    {
      title: 'forge in your harness',
      is: unlinked.length ? `not in ${listed(unlinked)}` : 'linked',
      text: unlinked.length ? 'With its skill there, an agent in a terminal can start a run.' : undefined,
      done: here.length > 0 && !unlinked.length,
      href: '#/library/harnesses/installed',
      action: unlinked.length ? 'Link it' : 'See it',
    },
    {
      title: 'A project',
      is: projects?.length ? (projects.length === 1 ? projects[0].name : counted(projects.length, 'project')) : 'none yet',
      text: projects?.length ? undefined : 'The folder that Forge is to work in.',
      done: !!projects?.length,
      href: '#/projects/all',
      action: projects?.length ? 'See it' : 'Open one',
    },
    ...(extensions ? [{ title: 'Extensions', is: `${on} on`, done: on > 0, href: '#/extensions/manage', action: 'See them' }] : []),
  ]
}

const STEPS = ['Say what you want, in your words', 'Draw it or look into it first, if that helps', 'Read the plan, and approve it', 'Watch it being built and checked']

export function FirstDay() {
  const things = useThings()
  const left = things?.filter((thing) => !thing.done).length ?? 0
  return (
    <div data-moves="first" className="mx-auto grid w-full max-w-[760px] grid-cols-1 items-start gap-2 px-4 pt-8 pb-4 @[640px]/home:grid-cols-2">
      <Section title="What is ready" action={things && <span className="px-1 text-[12px] text-muted-foreground">{left === 0 ? 'All set' : `${left} to settle`}</span>}>
        <ul className="m-0 flex min-h-[172px] list-none flex-col p-1.5 pt-0.5">
          {things?.map((thing) => (
            <Ready key={thing.title} sign={thing.done ? <Icon name="check" size={14} className="text-lamp-green" /> : <Lamp state="hollow-amber" label="to settle" />}>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="flex min-w-0 items-baseline gap-2">
                  <span className="truncate text-[13px] font-medium text-ink-strong">{thing.title}</span>
                  <span className="flex-none text-[12px] text-muted-foreground">{thing.is}</span>
                </span>
                {thing.text && <span className="text-[12px] leading-[17px] text-ink-2">{thing.text}</span>}
              </span>
              <AddressLink
                href={thing.href}
                className={thing.done ? 'flex-none text-[12px] text-ink-2 opacity-0 group-hover/ready:opacity-100 focus-visible:opacity-100' : 'flex-none text-[12px] text-ink-strong underline'}
              >
                {thing.action}
                <span className="sr-only">: {thing.title}</span>
              </AddressLink>
            </Ready>
          ))}
        </ul>
      </Section>
      <Section title="How it goes">
        <ol aria-label="How it goes" className="m-0 flex list-none flex-col p-1.5 pt-0.5">
          {STEPS.map((words, n) => (
            <Ready key={words} sign={<span className="text-[12px] text-muted-foreground tabular-nums">{n + 1}</span>}>
              <span className="text-[13px] text-ink">{words}</span>
            </Ready>
          ))}
        </ol>
        <p className="m-0 px-3.5 pb-3 text-[12px] leading-[17px] text-muted-foreground">
          An agent in <TextLink href="#/terminals">a terminal</TextLink> can start a run too, with /forge.
        </p>
      </Section>
    </div>
  )
}

function Ready({ sign, children }: { sign: ReactNode; children: ReactNode }) {
  return (
    <li className="group/ready grid grid-cols-[16px_minmax(0,1fr)] items-baseline gap-x-2 rounded-small px-2 py-[5px]">
      <span className="flex justify-center self-center">{sign}</span>
      <span className="flex min-w-0 items-baseline gap-3">{children}</span>
    </li>
  )
}

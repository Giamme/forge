// An installed skill in full, in the Skill pane while the installed ones show: which harness here loads it (or
// skips it, and why), the agents that carry it, where it is and where it came from, and its update or removal,
// each through its `forge skills` command, shown first.
import type { ReactNode } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { PathWords } from '@/components/forge/path-words'
import { Reading, Say } from '@/components/say'
import { ShowKey } from '@/components/show-key'
import { WordKey } from '@/components/word-key'
import { Button } from '@/components/ui/button'
import { agentKey, useAgents, useAgentsProject, useAgentsView } from '@/lib/agents'
import { useAsk } from '@/lib/ask'
import { manageAddress, useInstalledExtensions } from '@/lib/extensions'
import { groupSkills, harnessesHere, needsLook, skillKey, whySkipped } from '@/lib/skill-groups'
import { rescan, useCatalogue, useInstalledPick, useMarket, useSkillsVersion, useSkillsView, type Catalogue, type Market, type Skill, type SkillsView } from '@/lib/skills'
import { useTyped } from '@/lib/typed'
import { cn } from '@/lib/utils'
import { listed, upper } from '@/lib/words'
import { AddressLink } from './home-parts'
import { Copy } from './library-parts'
import { RemoveSummary, UpdateSummary } from './skills-parts'

export function InstalledSkill() {
  const { view, failure } = useSkillsView()
  const [version, changed] = useSkillsVersion()
  const [catalogue] = useCatalogue(version)
  const [market] = useMarket(version)
  const [picked] = useInstalledPick()
  if (!view || !catalogue.value) return <Reading what="the skills" error={catalogue.error} failure={failure} />
  const { skills } = catalogue.value
  // Before any pick: the first of the list.
  const entry = picked === null ? groupSkills(skills, catalogue.value, view)[0]?.skills[0] : skills.find((e) => skillKey(e) === picked)
  if (!entry) return <Say>{picked === null ? 'No skill is installed yet: the marketplace has some.' : 'That skill is not installed any more.'}</Say>
  return <SkillDetail key={skillKey(entry)} entry={entry} view={view} catalogue={catalogue.value} market={market.value ?? null} again={changed} />
}

function SkillDetail({ entry, view, catalogue, market, again }: { entry: Skill; view: SkillsView; catalogue: Catalogue; market: Market | null; again: () => void }) {
  const ask = useAsk()
  const home = catalogue.home ?? null
  const name = view.marketName(entry)
  const up = view.updateOf(entry, market)
  const here = harnessesHere(catalogue, view)
  const look = needsLook(entry, view, here)
  const absent = view.HARNESSES.filter((h) => !here.includes(h))
  const would = absent.filter((h) => view.cellOf(entry, h, home).state === 'yes')
  const installs = (entry.installs ?? []).map((i) => String((i as { path?: unknown })?.path ?? '')).filter(Boolean)
  const folders = installs.map((path) => view.short(path, home))
  const from = view.sourceText(entry.source, home)
  const version = entry.version ?? (entry.source as { version?: string } | null)?.version ?? null
  const source = entry.source as { kind?: string; extension?: string } | null
  const plugin = source?.kind === 'plugin'
  return (
    <section aria-label={`Skill ${entry.name}`} data-slot="skill-detail" className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto px-3 py-3" data-scroll-key="skill">
        <header className="flex flex-col gap-1.5">
          <h2 className="m-0 font-mono text-[15px] font-semibold wrap-anywhere text-ink-strong">{entry.name}</h2>
          {look && look.kind !== 'skipped' && (
            <span className="flex items-start gap-1.5 text-[12px] text-warn-ink">
              <Lamp className="mt-[3px]" state="hollow-amber" decorative />
              {look.why}
            </span>
          )}
          {entry.description && <p className="m-0 text-body text-ink">{entry.description}</p>}
        </header>
        <Part title="On this machine">
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
            {here.map((h) => {
              const cell = view.cellOf(entry, h, home)
              return (
                <li key={h} className="grid grid-cols-[auto_88px_minmax(0,1fr)] items-start gap-x-2 text-[12px] leading-[18px]">
                  <Lamp className="mt-[5px]" state={cell.state === 'none' ? 'off' : cell.state === 'skip' || cell.clash ? 'hollow-amber' : 'green'} decorative />
                  <span className={cn('mono-code', cell.state === 'none' ? 'text-muted-foreground' : 'text-ink')}>{h}</span>
                  <span className={cn('min-w-0 break-words', cell.state === 'skip' ? 'text-warn-ink' : 'text-muted-foreground')}>
                    {cell.state === 'yes' ? (cell.clash ? 'Loads it, but another skill has its name' : 'Loads it') : cell.state === 'skip' ? upper(whySkipped(cell.title, h)) : 'Not in a folder it reads'}
                  </span>
                </li>
              )
            })}
          </ul>
          {!!entry.yaml_problems?.length && look?.kind === 'skipped' && (
            <p className="m-0 text-[12px] text-ink-2">
              Put that line of its SKILL.md right, then{' '}
              <WordKey onClick={() => ask(rescan(again))}>rescan</WordKey>
              .
            </p>
          )}
          {absent.length > 0 && (
            <p className="m-0 text-[12px] text-muted-foreground">
              Not on PATH here: {listed(absent)}.{would.length > 0 && ` ${would.length === absent.length ? (would.length === 1 ? 'It' : 'They') : listed(would)} would load it.`}
            </p>
          )}
        </Part>
        <AgentsWith entry={entry} catalogue={catalogue} />
        <Part title="Where" action={installs.length === 1 ? <Copy command={installs[0]}>Copy path</Copy> : undefined}>
          {folders.length ? (
            folders.map((f, i) => (
              <span key={f} className="flex items-center gap-1">
                <span className="min-w-0 font-mono text-[12px] wrap-anywhere text-ink"><PathWords text={f} /></span>
                <ShowKey path={installs[i]!} what={f} className="-my-1.5 flex-none" />
              </span>
            ))
          ) : (
            <span className="text-[12px] text-muted-foreground">—</span>
          )}
        </Part>
        <Part title="From">
          <span className="font-mono text-[12px] wrap-anywhere text-ink"><PathWords text={from || '—'} /></span>
          {(version || entry.license) && (
            <span className="mono-meta text-muted-foreground">{[version && `version ${version}`, entry.license && `licence ${entry.license}`].filter(Boolean).join(' · ')}</span>
          )}
        </Part>
      </div>
      <div className="flex flex-none flex-wrap items-center gap-2 border-t border-rule px-3 py-2.5">
        {up && (
          <Button
            size="sm"
            onClick={() =>
              ask({
                title: `Update ${up.name} from ${up.from} to ${up.version}?`,
                text: 'A copy changed since it was installed is left as it is.',
                action: 'Update',
                request: { kind: 'skills.update', names: [up.name] },
                summary: (state) => <UpdateSummary state={state} view={view} home={home} />,
                onDone: again,
              })
            }
          >
            Update to {up.version}
          </Button>
        )}
        {name ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              ask({
                title: `Remove ${name}${folders.length ? ` (${folders.join(', ')})` : ''}?`,
                text: `Every harness that reads ${folders.length === 1 ? 'that folder' : 'those folders'} stops loading it.`,
                action: 'Remove',
                destructive: true,
                request: { kind: 'skills.remove', name },
                summary: (state) => <RemoveSummary state={state} view={view} home={home} />,
                onDone: again,
              })
            }
          >
            Remove
          </Button>
        ) : source?.kind === 'extension' ? (
          <FromExtension id={source.extension ?? ''} />
        ) : (
          <span className="text-[12px] text-muted-foreground">{plugin ? 'From a plugin: its harness manages it.' : 'Not from the marketplace: forge leaves it as it is.'}</span>
        )}
      </div>
    </section>
  )
}

// FromExtension leads to the page of the extension that brought the skill, which updates it and takes it out. One that is not here
// any more left its skill behind: forge takes that out.
function FromExtension({ id }: { id: string }) {
  const list = useInstalledExtensions()
  const command = useTyped(`forge skills remove --extension ${id}`)
  const e = list?.extensions.find((one) => one.id === id)
  return (
    <span className="text-[12px] text-pretty text-muted-foreground">
      {e ? (
        <>
          The extension{' '}
          <AddressLink href={manageAddress(e, list!.extensions)} className="text-ink underline">
            {e.name}
          </AddressLink>{' '}
          brought it: its page updates it and takes it out.
        </>
      ) : (
        list && (
          <>
            An extension brought it that is not here now. <code className="mono-code wrap-anywhere text-ink">{command}</code> takes it out.
          </>
        )
      )}
    </span>
  )
}

// AgentsWith is which of the agents carry the skill, each a link to it.
function AgentsWith({ entry, catalogue }: { entry: Skill; catalogue: Catalogue }) {
  const { view } = useAgentsView()
  const [project] = useAgentsProject()
  const [listing] = useAgents(project, 0)
  if (!view || !listing.value) return null
  const agents = listing.value.agents.filter((a) => a.skills?.some((ref) => view.resolve(ref, catalogue)?.id === entry.id))
  return (
    <Part title="Agents with it">
      {agents.length ? (
        <span className="flex flex-wrap gap-x-3 gap-y-1">
          {agents.map((a) => (
            <AddressLink key={agentKey(a)} href={`#/library/agents/list?agent=${encodeURIComponent(agentKey(a))}`} className="text-[13px] font-semibold text-ink-strong">
              {a.name}
            </AddressLink>
          ))}
        </span>
      ) : (
        <span className="text-[12px] text-muted-foreground">None.</span>
      )}
    </Part>
  )
}

function Part({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="flex min-h-5 items-center justify-between gap-2">
        <h3 className="m-0 label-small text-muted-foreground">{title}</h3>
        {action}
      </span>
      {children}
    </div>
  )
}

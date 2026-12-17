// The first launch (G2, board 7): what the app found, in three steps, before the workbench. Harnesses:
// forge's six agent CLIs on this machine, where each is, its version and forge's skill in it. Models: the
// profile forge routes tasks by, and the others it has. Projects: the repositories forge has run in.
// Each step can be skipped, and so can the whole setup; nothing is written without the confirm dialog
// (forge install, forge config profile use). It is shown once, and again from Settings.
import { useState, type ReactNode } from 'react'
import { Icon } from '@/components/icons'
import { Lamp, type LampState } from '@/components/forge/lamp'
import { Plate } from '@/components/forge/plate'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAsk } from '@/lib/ask'
import { repoOf, type RunSummary } from '@/lib/forge'
import { PICKED_KEY, scanHarnesses, shortPath, skillNeedsLink, SKILL_WORDS, useHarnesses, type Found, type Report } from '@/lib/harnesses'
import { useRuns } from '@/lib/live'
import { usePrefsStore } from '@/lib/prefs'
import { SETUP_DONE_KEY, TIERS, useSetup, type Profile, type Setup } from '@/lib/setup'
import { ago, useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { HarnessLamp } from '@/panels/harness-parts'
import { linkAsk } from '@/panels/harness-logic'
import { useCommands } from './context'
import { WindowControls } from './WindowControls'

const STEPS = ['Harnesses', 'Models', 'Projects'] as const

export function SetupPage() {
  const [step, setStep] = useState(0)
  const report = useHarnesses() // followed through every step: Back shows it at once
  const prefs = usePrefsStore()
  const commands = useCommands()
  const finish = () => void prefs.set(SETUP_DONE_KEY, true)
  // seeHarness ends the setup in the Harnesses layout, the harness picked and the Marketplace in front.
  const seeHarness = (id?: string) => {
    if (id) void prefs.set(PICKED_KEY, id)
    commands.switchLayout('harnesses')
    commands.openPanel(id ? 'harness' : 'marketplace')
    finish()
  }
  return (
    <div data-slot="setup" className="flex h-full min-w-[1024px] flex-col bg-desk">
      <header data-window-drag className="relative flex min-h-header flex-wrap items-center gap-x-3.5 gap-y-1.5 border-b border-rule px-3.5 box-border">
        <Plate size="brand">Forge</Plate>
        <span className="label-small text-muted-foreground">Setup</span>
        <span className="flex-1" />
        <ol aria-label="Setup steps" className="m-0 flex list-none flex-wrap items-center gap-2 p-0">
          {STEPS.map((name, index) => (
            <li key={name} className="flex items-center gap-2">
              {index > 0 && <span aria-hidden="true" className="h-px w-[18px] bg-rule-2" />}
              <button
                type="button"
                aria-current={index === step ? 'step' : undefined}
                onClick={() => setStep(index)}
                className={cn(
                  'flex cursor-pointer items-center gap-1.5 label-small text-[12px] outline-none focus-visible:ring-2 focus-visible:ring-route',
                  index === step ? 'text-ink-strong' : 'text-muted-foreground',
                )}
              >
                <Lamp state={index < step ? 'green' : index === step ? 'route' : 'off'} decorative />
                {name}
              </button>
            </li>
          ))}
        </ol>
        <WindowControls />
      </header>
      <main className="flex min-h-0 flex-1 justify-center overflow-auto px-6 pt-10 pb-7" aria-label="Setup">
        <div className="flex w-full max-w-[980px] min-w-0 flex-col gap-[18px]">
          {step === 0 && <HarnessStep report={report} onSee={seeHarness} />}
          {step === 1 && <ModelStep />}
          {step === 2 && <ProjectStep />}
          <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-2">
            {step > 0 && (
              <Button variant="outline" onClick={() => setStep(step - 1)}>
                Back
              </Button>
            )}
            <span className="flex-1" />
            <Button variant="outline" onClick={finish}>
              {step === STEPS.length - 1 ? 'Skip' : 'Skip setup'}
            </Button>
            {step < STEPS.length - 1 ? (
              <Button size="lg" onClick={() => setStep(step + 1)}>
                Continue to {STEPS[step + 1].toLowerCase()}
                <Icon name="arrow" size={14} />
              </Button>
            ) : (
              <Button size="lg" onClick={finish}>
                Open the dashboard
                <Icon name="arrow" size={14} />
              </Button>
            )}
          </div>
        </div>
      </main>
    </div>
  )
}

function Intro({ step, title, lead }: { step: number; title: string; lead: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="label-small text-[12px] text-muted-foreground">
        Step {step + 1} of {STEPS.length} · {STEPS[step]}
      </div>
      <h1 className="m-0 text-[34px] leading-[1.15] font-semibold text-ink-strong">{title}</h1>
      <p className="m-0 text-[15px] text-ink-2">{lead}</p>
    </div>
  )
}

function Module({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section aria-label={label} className="overflow-hidden rounded-md border border-rule bg-module">
      {children}
    </section>
  )
}

function HarnessStep({ report, onSee }: { report: Report | undefined; onSee: (id?: string) => void }) {
  const ask = useAsk()
  const found = report?.harnesses.filter((f) => f.state !== 'missing') ?? []
  const title = !report ? 'Looking for harnesses' : found.length === 0 ? 'No harness found' : `${found.length} ${found.length === 1 ? 'harness' : 'harnesses'} found`
  return (
    <>
      <Intro
        step={0}
        title={title}
        lead={
          report && found.length === 0
            ? "forge works with six agent CLIs, and none is on this machine. The Marketplace says what each offers, and installs one."
            : 'The dashboard is optional. /forge keeps working from any agent CLI.'
        }
      />
      {report && (
        <Module label="Harnesses on this machine">
          <HarnessTable report={report} onLink={() => ask(linkAsk())} onSee={onSee} />
        </Module>
      )}
      {report && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 mono-meta text-muted-foreground">
          <span title={report.looked.join('\n') || undefined}>
            looked in PATH{report.looked.length ? ` and ${report.looked.length} known ${report.looked.length === 1 ? 'folder' : 'folders'}` : ''}
          </span>
          <Button variant="link" size="sm" disabled={report.scanning} onClick={() => void scanHarnesses().catch(() => {})}>
            {report.scanning ? 'Scanning…' : 'Scan again'}
          </Button>
          {found.length === 0 && (
            <Button size="sm" onClick={() => onSee()}>
              Open the Marketplace
            </Button>
          )}
        </div>
      )}
      <Module label="How the app behaves">
        <div className="flex flex-wrap">
          <Rule title="Optional">forge works the same without this app.</Rule>
          <Rule title="Asks first">Installs, updates and runs wait for your key.</Rule>
          <Rule title="Same commands" last>
            Every key runs a forge command you could type.
          </Rule>
        </div>
      </Module>
    </>
  )
}

function Rule({ title, children, last = false }: { title: string; children: ReactNode; last?: boolean }) {
  return (
    <div className={cn('flex min-w-[220px] flex-1 flex-col gap-1 px-4 py-3.5 text-body text-ink', !last && 'border-r border-rule')}>
      <div className="font-display text-[13px] font-bold text-ink-strong">{title}</div>
      <div>{children}</div>
    </div>
  )
}

function HarnessTable({ report, onLink, onSee }: { report: Report; onLink: () => void; onSee: (id: string) => void }) {
  const next = (f: Found): ReactNode => {
    if (f.state === 'missing')
      return (
        <Button size="sm" variant="outline" aria-label={`See ${f.id}`} onClick={() => onSee(f.id)}>
          See it
        </Button>
      )
    if (skillNeedsLink(f.skill) && report.link && !report.read_only)
      return (
        <Button size="sm" variant="outline" onClick={onLink}>
          Link forge
        </Button>
      )
    return null
  }
  return (
    <Table className="min-w-[640px]">
      <TableHeader>
        <TableRow>
          <TableHead className="w-[22%] pl-3.5">Harness</TableHead>
          <TableHead className="w-[13%]">Version</TableHead>
          <TableHead className="w-[31%]">Found at</TableHead>
          <TableHead className="w-[20%]">forge skill</TableHead>
          <TableHead className="w-[14%]">Next</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {report.harnesses.map((f) => (
          <TableRow key={f.id} data-harness={f.id}>
            <TableHead scope="row" className="pl-3.5">
              <span className="flex items-center gap-2">
                <HarnessLamp found={f} />
                <span className={cn('text-[15px] font-semibold', f.state === 'missing' ? 'text-ink-2' : 'text-ink-strong')}>{f.id}</span>
              </span>
            </TableHead>
            <TableCell className="mono-meta text-ink">{f.version ?? ''}</TableCell>
            <TableCell className="mono-meta [overflow-wrap:anywhere] text-muted-foreground">
              {f.state === 'missing' ? `${f.binary} is not on PATH` : shortPath(f.path)}
              {f.state === 'off-path' && <span className="text-warn-ink"> (not on PATH)</span>}
            </TableCell>
            <TableCell className={cn('text-body', f.skill.state === 'not-linked' ? 'text-ink-strong' : 'text-ink-2')}>
              {f.state === 'missing' || !f.skill.state ? '' : SKILL_WORDS[f.skill.state]}
            </TableCell>
            <TableCell>{next(f)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

function specs(list: string[] | undefined): string {
  return list?.length ? list.join(', ') : '—'
}

function ModelStep() {
  const setup = useSetup()
  const ask = useAsk()
  const current = setup.value?.profiles.default?.name ?? null
  const profiles = setup.value?.profiles.profiles ?? []
  const use = (profile: Profile) =>
    ask({
      title: `Route forge's runs by ${profile.name}?`,
      text: 'It becomes the default profile: every run uses it unless it names another. Runs at work keep theirs.',
      action: `Use ${profile.name}`,
      request: { kind: 'profile.use', name: profile.name },
      onDone: () => setup.again(),
    })
  return (
    <>
      <Intro
        step={1}
        title={setup.error ? "forge's setup could not be read" : current ? `Models: ${current}` : 'Models: no default profile'}
        lead={
          setup.error ? (
            <span className="text-alert-ink">{setup.error}</span>
          ) : (
            'forge picks the models of a task by its difficulty, from a profile. The default profile is the one every run uses unless it names another.'
          )
        }
      />
      {setup.value && (
        <Module label="Model profiles">
          <Table className="min-w-[760px]">
            <TableHeader>
              <TableRow>
                <TableHead className="w-[18%] pl-3.5">Profile</TableHead>
                <TableHead className="w-[30%]">Dwarf by difficulty</TableHead>
                <TableHead className="w-[30%]">Review by difficulty</TableHead>
                <TableHead className="w-[12%]">Planner</TableHead>
                <TableHead className="w-[10%]">
                  <span className="sr-only">Use</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {profiles.map((profile) => {
                const routing = profile.body?.routing
                const isCurrent = profile.name === current
                return (
                  <TableRow key={profile.name} aria-selected={isCurrent || undefined} data-profile={profile.name}>
                    <TableHead scope="row" className="pl-3.5">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="text-[15px] font-semibold text-ink-strong">{profile.name}</span>
                        <span className="mono-meta text-muted-foreground">{profile.level}</span>
                        {isCurrent && <Badge variant="label">default</Badge>}
                      </span>
                    </TableHead>
                    <TableCell className="mono-meta text-ink">
                      <Tiers routing={routing?.dwarf} />
                    </TableCell>
                    <TableCell className="mono-meta text-ink">
                      <Tiers routing={routing?.qa} />
                    </TableCell>
                    <TableCell className="mono-meta text-ink">{routing?.planner ?? '—'}</TableCell>
                    <TableCell className="text-right">
                      {!isCurrent && (
                        <Button size="sm" variant="outline" aria-label={`Use ${profile.name}`} onClick={() => use(profile)}>
                          Use
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </Module>
      )}
      {setup.value && <SetupFacts setup={setup.value} />}
    </>
  )
}

function Tiers({ routing }: { routing?: Record<string, string[]> }) {
  if (!routing) return <span className="text-muted-foreground">—</span>
  return (
    <span className="flex flex-col">
      {TIERS.map((tier) => (
        <span key={tier}>
          <span className="text-muted-foreground">{tier} </span>
          {specs(routing[tier])}
        </span>
      ))}
    </span>
  )
}

// SetupFacts are forge's other setup answers that bear on the app, with where each is changed.
function SetupFacts({ setup }: { setup: Setup }) {
  const answers = setup.setup.answers
  const facts: [string, string][] = [
    ['Review threshold', String(answers.qa_threshold ?? '—')],
    ['Harnesses for agents', (setup.setup.agents ?? []).join(', ') || '—'],
    ['forge-ui', String(answers.ui ?? '—')],
  ]
  return (
    <div className="flex flex-wrap gap-x-6 gap-y-1 mono-meta text-muted-foreground">
      {facts.map(([name, value]) => (
        <span key={name}>
          {name} <span className="text-ink">{value}</span>
        </span>
      ))}
      {setup.setup.where?.models && <span>change the default later with {setup.setup.where.models.change}</span>}
    </div>
  )
}

interface Project {
  folder: string
  runs: number
  last: number | null // epoch seconds
}

// projectsOf groups forge's runs by repository, the most recent first.
function projectsOf(runs: RunSummary[] | undefined): Project[] {
  const byFolder = new Map<string, Project>()
  for (const run of runs ?? []) {
    const folder = repoOf(run)
    if (!folder) continue
    const project = byFolder.get(folder) ?? { folder, runs: 0, last: null }
    project.runs += 1
    if (run.updated !== null && (project.last === null || run.updated > project.last)) project.last = run.updated
    byFolder.set(folder, project)
  }
  return [...byFolder.values()].sort((a, b) => (b.last ?? 0) - (a.last ?? 0))
}

function ProjectStep() {
  const runs = useRuns()
  const now = useNow(60_000)
  const projects = projectsOf(runs.value?.runs)
  const lamp = (project: Project): LampState => (project.last !== null && now / 1000 - project.last < 86400 ? 'green' : 'off')
  return (
    <>
      <Intro
        step={2}
        title={runs.loading ? 'Reading forge\'s runs' : projects.length === 0 ? 'No project yet' : `${projects.length} ${projects.length === 1 ? 'project' : 'projects'}`}
        lead={
          projects.length === 0 && !runs.loading
            ? 'A project is a repository forge has run in. Start a run from your agent with /forge, or here with New run, and it shows here.'
            : 'The repositories forge has run in. Terminals opens harnesses and shells in them, and Projects lists them.'
        }
      />
      {projects.length > 0 && (
        <Module label="Projects">
          <Table className="min-w-[640px]">
            <TableHeader>
              <TableRow>
                <TableHead className="w-[26%] pl-3.5">Project</TableHead>
                <TableHead className="w-[44%]">Folder</TableHead>
                <TableHead className="w-[12%]">Runs</TableHead>
                <TableHead className="w-[18%]">Last run</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {projects.map((project) => (
                <TableRow key={project.folder}>
                  <TableHead scope="row" className="pl-3.5">
                    <span className="flex items-center gap-2">
                      <Lamp state={lamp(project)} label={lamp(project) === 'green' ? 'active today' : 'quiet'} />
                      <span className="text-[15px] font-semibold text-ink-strong">{project.folder.split(/[/\\]/).pop()}</span>
                    </span>
                  </TableHead>
                  <TableCell className="mono-meta [overflow-wrap:anywhere] text-muted-foreground">{shortPath(project.folder)}</TableCell>
                  <TableCell className="mono-meta text-ink">{project.runs}</TableCell>
                  <TableCell className="mono-meta text-muted-foreground">{project.last !== null ? ago(now - project.last * 1000) : '—'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Module>
      )}
    </>
  )
}

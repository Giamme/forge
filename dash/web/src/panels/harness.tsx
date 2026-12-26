// This harness (G4 and G5, boards 8 and 9, right): the harness picked in Harnesses or the Marketplace.
// Installed: where it is, how it was installed, forge's skill in it, the newest version its channel
// offers, and the update: the exact lines it runs (through the channel it was installed with, then the
// harness once, then forge doctor), what uses it now, Update (it waits while anything uses it) and Skip.
// Not installed: its channels on this system, the lines each runs, and Install. A harness the app
// cannot update or install itself shows the line to run in a terminal, and why.
import { Fragment, useRef } from 'react'
import { Banner } from '@/components/banner'
import { Lamp } from '@/components/forge/lamp'
import { PathWords } from '@/components/forge/path-words'
import { KeyValue } from '@/components/key-value'
import { Problem } from '@/components/problem'
import { Button } from '@/components/ui/button'
import { Empty, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useAsk } from '@/lib/ask'
import {
  newestOf,
  skillNeedsLink,
  SKILL_WORDS,
  skipKey,
  useCatalogue,
  useHarnesses,
  useHarnessUsage,
  useSkipped,
  type Action,
  type CatalogueEntry,
  type Found,
  type Newest,
  type Report,
  type SkillState,
  type Use,
} from '@/lib/harnesses'
import { usePrefsStore } from '@/lib/prefs'
import { shortPath } from '@/lib/short-path'
import { agoSaid, useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import type { PanelProps } from '@/workbench/panels'
import { harnessLamp, installAsk, linkAsk, updateAsk, useInstall, usePicked, usesText } from './harness-logic'
import { ByHandKey, ManualNote, Source, Steps, WillRun } from './harness-parts'
import { OpenSession } from './open-session'

const SHOWN_MODELS = 6

export default function HarnessPanel(_props: PanelProps) {
  const report = useHarnesses()
  const box = useRef<HTMLDivElement>(null)
  const usage = useHarnessUsage(box)
  const [picked] = usePicked(report)
  const catalogue = useCatalogue()
  const found = report?.harnesses.find((f) => f.id === picked)
  const entry = catalogue.value?.harnesses.find((e) => e.id === picked)
  return (
    <div ref={box} data-slot="harness" className="flex h-full min-h-0 flex-col overflow-auto" aria-busy={!report || undefined}>
      {!report ? null : !found ? (
        <Empty className="min-h-full">
          <EmptyIcon name="term" />
          <EmptyTitle>No harness picked</EmptyTitle>
          <EmptyDescription>Pick one in Harnesses or the Marketplace to see its versions and updates here.</EmptyDescription>
        </Empty>
      ) : found.state === 'missing' ? (
        <InstallView key={found.id} found={found} report={report} entry={entry} />
      ) : (
        <InstalledView key={found.id} found={found} report={report} entry={entry} uses={(usage.uses ?? []).filter((use) => use.harness === found.id)} />
      )}
    </div>
  )
}

function Head({ label, tone, title, meta }: { label: string; tone?: 'warn'; title: string; meta?: string }) {
  return (
    <div>
      <div className={cn('label-small', tone === 'warn' ? 'text-warn-ink' : 'text-muted-foreground')}>{label}</div>
      <h2 className="m-0 text-[22px] leading-[1.2] font-semibold text-ink-strong">{title}</h2>
      {meta && <div className="mt-0.5 mono-meta text-muted-foreground">{meta}</div>}
    </div>
  )
}

function Keys({ children }: { children: React.ReactNode }) {
  return <div className="mt-auto flex flex-wrap gap-1.5 border-t border-rule px-3.5 py-3">{children}</div>
}

// newestText says what the channel offers, and when it was asked.
function newestText(newest: Newest | undefined, now: number): string {
  if (!newest) return 'not checked yet'
  const when = newest.checked ? `, checked ${agoSaid(now - newest.checked)}` : ''
  switch (newest.state) {
    case 'ready':
      return `${newest.version} is out${when}`
    case 'current':
      return `${newest.version ?? 'this one'}${newest.detail ? ` (${newest.detail})` : ''}${when}`
    case 'offline':
      return `the channel could not be reached${when}: it is asked again later`
    case 'error':
      return `the channel answered something else${when}${newest.detail ? `: ${newest.detail}` : ''}`
  }
  return newest.detail || 'the channel says nothing the app can read'
}

// skillMore is what to say after the word for forge's skill in a harness: what was found, or where the link is.
function skillMore(skill: SkillState): string {
  return skill.text || (skill.state === 'linked' ? shortPath(skill.path) : '')
}

function InstalledView({ found, report, entry, uses }: { found: Found; report: Report; entry?: CatalogueEntry; uses: Use[] }) {
  const ask = useAsk()
  const prefs = usePrefsStore()
  const skipped = useSkipped()
  const now = useNow(30_000)
  const more = skillMore(found.skill)
  const newest = newestOf(report, found.id, skipped[found.id])
  const update: Action | null | undefined = report.update[found.id]
  const ready = newest?.state === 'ready'
  const lamp = harnessLamp(found)
  // One that has just come is asked for at once (internal/harness checkNew). Until the answer is there, nothing says that there is anything to update.
  const settled = newest ? newest.state === 'current' : report.checks === 'daily'
  const canUpdate = !!update?.lines?.length && !update.manual && !settled
  const manual = update?.manual?.runs && settled ? undefined : update?.manual
  const label = ready ? 'Update ready' : newest?.state === 'current' ? 'Up to date' : lamp.word === 'found' ? 'Installed' : lamp.word
  const models = found.models ?? []
  return (
    <>
      <div className="flex flex-col gap-3.5 p-3.5">
        <Head
          label={label[0].toUpperCase() + label.slice(1)}
          tone={ready ? 'warn' : undefined}
          title={`${found.id} ${ready && newest?.version ? newest.version : (found.version ?? '')}`.trim()}
          meta={ready ? `Installed ${found.version}` : undefined}
        />
        <Problem text={!found.version && found.broken} />
        {found.state === 'off-path' && (
          <Banner tone="warn" lamp={<Lamp state="hollow-amber" decorative />} title="Not on PATH.">
            forge does not find it at {shortPath(found.path)}: add its folder to PATH, then Scan.
          </Banner>
        )}
        {uses.length > 0 && (
          <Banner tone="warn" lamp={<Lamp state="hollow-amber" decorative />} title={`In use by ${usesText(uses)}.`}>
            {canUpdate ? `The update waits for ${uses.length === 1 ? 'it' : 'them'}.` : ''}
          </Banner>
        )}
        {manual ? (
          <div className="flex flex-col gap-1">
            <span className="label-small text-muted-foreground">Update by hand</span>
            <ManualNote manual={manual} />
          </div>
        ) : canUpdate ? (
          <>
            <WillRun lines={update!.lines!} />
            <Steps
              items={[
                `Through ${found.channel.name}, the way it was installed${found.channel.prefix ? `, into ${shortPath(found.channel.prefix)}` : ''}`,
                'It starts once after: if it does not, the update counts as failed and says why',
                report.forge ? 'forge doctor checks that forge still finds it' : 'forge was not found, so forge doctor does not run',
              ]}
            />
            {update?.source && <Source href={update.source}>Where this command comes from</Source>}
          </>
        ) : null}
        <div className="flex flex-col">
          {/* Of one installed another way, the note above says so, and why there is no newest version. */}
          {found.channel.id !== 'other' && (
            <>
              <KeyValue name="Newest">
                <span className="text-body">{newestText(newest, now)}</span>
                {newest?.source?.startsWith('https://') && <Source href={newest.source} />}
              </KeyValue>
              <KeyValue name="Installed">
                <span className="text-body">
                  {found.channel.name}
                  {found.channel.package ? ` · ${found.channel.package}` : ''}
                  {found.channel.moved_to ? ` (now ${found.channel.moved_to})` : ''}
                </span>
              </KeyValue>
            </>
          )}
          <KeyValue name="Found at">
            <span className="mono-code [overflow-wrap:anywhere] text-ink" title={found.real && found.real !== found.path ? `links to ${found.real}` : undefined}>
              <PathWords text={shortPath(found.path)} />
            </span>
          </KeyValue>
          <KeyValue name="forge skill">
            <span className="text-body" title={found.skill.path}>
              {found.skill.state ? SKILL_WORDS[found.skill.state] : 'unknown'}
              {more ? <span className="text-ink-2">: {more}</span> : null}
            </span>
          </KeyValue>
          <KeyValue name="Models">
            <span className="text-body" title={models.map((m) => `${m.alias} → ${m.model}`).join('\n')}>
              {models.length === 0 ? 'none in forge’s registry' : `${models.length}: `}
              {models.slice(0, SHOWN_MODELS).map((m, at) => (
                <Fragment key={m.alias}>
                  {at > 0 && ' '}
                  {/* A name with a hyphen goes to the next line whole. */}
                  <span className="whitespace-nowrap">
                    {m.alias}
                    {at < models.length - 1 && ','}
                  </span>
                </Fragment>
              ))}
              {models.length > SHOWN_MODELS && ' …'}
            </span>
          </KeyValue>
          {entry && (
            <KeyValue name="About">
              <Source href={entry.docs.url}>{entry.docs.title}</Source>
            </KeyValue>
          )}
        </div>
      </div>
      <Keys>
        {canUpdate && (
          <Button onClick={() => ask(updateAsk(found, newest, uses))}>
            {uses.length ? 'Update when idle' : 'Update'}
          </Button>
        )}
        <ByHandKey manual={manual} title={`Update ${found.id}`} />
        {ready && newest?.version && (
          <Button variant="outline" onClick={() => prefs.set(skipKey(found.id), newest.version!)} title="Not offered again until a newer version is out">
            Skip {newest.version}
          </Button>
        )}
        {skillNeedsLink(found.skill) && report.link && (
          <Button variant={canUpdate || manual?.runs ? 'outline' : 'default'} onClick={() => ask(linkAsk())}>
            Link forge
          </Button>
        )}
        {found.state !== 'off-path' && (
          <OpenSession harness={found.id} variant="outline" disabled={report.read_only}>
            Open a session
          </OpenSession>
        )}
      </Keys>
    </>
  )
}

function InstallView({ found, report, entry }: { found: Found; report: Report; entry?: CatalogueEntry }) {
  const ask = useAsk()
  const installs = report.install[found.id] ?? []
  const [installOf, choose] = useInstall(report)
  const action = installOf(found.id)
  const models = found.models ?? []
  const binary = entry?.binary ?? found.binary
  return (
    <>
      <div className="flex flex-col gap-3.5 p-3.5">
        <Head
          label="Not installed"
          title={found.id}
          meta={`${models.length} ${models.length === 1 ? 'model' : 'models'}${entry ? ` · effort ${entry.efforts.text}` : ''}`}
        />
        {entry && (
          <p className="m-0 text-body text-ink">
            {entry.pitch.text} <span className="text-ink-2">By </span>
            <Source href={entry.maker.source}>{entry.maker.text}</Source>
            <span className="text-ink-2">{'\u00a0· '}</span>
            <Source href={entry.licence.source}>{entry.licence.text}</Source>
          </p>
        )}
        {installs.length === 0 ? (
          <p className="m-0 text-body text-ink-2">The app knows no way to install it on this system.</p>
        ) : (
          <>
            {installs.length > 1 && (
              <div className="flex flex-col gap-1">
                <span className="label-small text-muted-foreground">Install with</span>
                <ToggleGroup size="sm" aria-label="Install with" value={[action?.channel ?? '']} onValueChange={(value) => value[0] && choose(found.id, value[0])}>
                  {installs.map((a) => (
                    <ToggleGroupItem key={a.channel} value={a.channel ?? ''}>
                      {a.name}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              </div>
            )}
            {action?.manual ? (
              <div className="flex flex-col gap-1">
                <span className="label-small text-muted-foreground">Install by hand</span>
                <ManualNote manual={action.manual} />
              </div>
            ) : (
              action?.lines && <WillRun lines={action.lines} />
            )}
            <Steps
              items={[
                "The harness's own installer, nothing repackaged",
                `You sign in to it in a terminal: run ${binary} once`,
                report.forge ? 'Then Link forge links its skill, and forge doctor finds it' : 'forge links its skill once forge is installed',
              ]}
            />
          </>
        )}
        {(action?.source || entry) && (
          <p className="m-0 flex flex-wrap gap-x-4 gap-y-2 text-body">
            {action?.source && <Source href={action.source}>Where this command comes from</Source>}
            {entry && <Source href={entry.docs.url}>{entry.docs.title}</Source>}
          </p>
        )}
      </div>
      <Keys>
        {action && !action.manual && (
          <Button onClick={() => ask(installAsk(found.id, action))}>Install</Button>
        )}
        <ByHandKey manual={action?.manual} title={`Install ${found.id}`} />
      </Keys>
    </>
  )
}

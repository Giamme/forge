// The finding picked in Findings, in full: what its reviewer wrote, where, which run and review it comes
// from, how often it came back, what forge recorded of it, and what to do with it. With none picked, where
// the open findings are: a press lists only those.
import type { ReactNode } from 'react'
import { Markdown } from '@/components/forge/markdown'
import { PathName } from '@/components/forge/path-name'
import { Severity } from '@/components/forge/severity'
import { Icon } from '@/components/icons'
import { KeyValue } from '@/components/key-value'
import { Reading, Say } from '@/components/say'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useRuns } from '@/lib/live'
import { fileOf, findingKey, fpOf, isOpen, recordedOf, SEVERITIES, severityOf, textOf, useFindings, type Finding, type ProjectRow } from '@/lib/projects'
import { runTitle } from '@/lib/runview'
import { ago, useNow } from '@/lib/time'
import { cn, tally } from '@/lib/utils'
import { useCommands } from '@/workbench/context'
import { openFinding } from '@/workbench/open-finding'
import { runHref } from '@/workbench/pages'
import { FindingActions } from './finding-actions'
import { IssueLink } from './finding-filing'
import { FindingState } from './finding-parts'
import { AddressLink } from './home-parts'
import { Model } from './library-parts'
import { useFindingsPick } from './use-project'

// What forge means by a state that its word alone does not say.
const MEANS: Record<string, string> = {
  'to-file': 'forge keeps a draft issue for it. “File as an issue” sends it to GitHub, once you have seen what it says.',
  'to-file here': 'forge keeps a draft issue for it. This project is not on GitHub, so it stays here.',
  swept: 'The run fixed it itself, before it ended.',
  superseded: 'A later review of the same work did not find it again.',
  shadow: 'A second review found it: it checks the first, and holds nothing back.',
  unlabelled: 'Its reviewer did not say whether it is confirmed.',
}

export function FindingPeek({ project }: { project: ProjectRow }) {
  const [findings, changed] = useFindings(project.id)
  const { picked } = useFindingsPick(project.id)
  const rows = findings.value?.rows
  if (!rows) return <Reading what="the findings" error={findings.error} />
  const finding = picked ? rows.find((row) => findingKey(row) === picked) : undefined
  if (!finding) return <WhereTheyAre project={project} rows={rows} />
  return <FindingDetail key={picked} project={project} repo={findings.value?.repo} finding={finding} onChanged={changed} />
}

interface DetailProps {
  project: ProjectRow
  repo: string | null | undefined // its GitHub repository
  finding: Finding
  onChanged: () => void
}

function FindingDetail({ project, repo, finding, onChanged }: DetailProps) {
  const store = useCommands()
  const now = useNow(60_000)
  const runs = useRuns().value?.runs
  const goal = (key: string | null | undefined) => {
    const run = runs?.find((r) => r.key === key)
    return run && runTitle(run)
  }
  const p = severityOf(finding)
  const { run, task, attempt, location } = finding
  const seen = finding.occurrences ?? []
  const at = [task ?? (finding.final_review ? 'final review' : null), attempt ? `try ${attempt}` : null].filter(Boolean).join(' · ')
  const means = (repo === '' ? MEANS[`${finding.status} here`] : undefined) ?? MEANS[finding.status]
  const inTheDiff = (asking: boolean) =>
    run && (
      <Button size="sm" variant={asking ? 'outline' : 'default'} onClick={() => openFinding(store, finding)}>
        See it in the diff
      </Button>
    )
  return (
    <div data-slot="finding-detail" className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 overflow-auto">
        <section aria-label="The finding" className="flex flex-col gap-2 p-3">
          <div className="flex items-center gap-2">
            {p !== null && <Severity p={p} />}
            <FindingState finding={finding} />
            <span className="flex-1" />
            {finding.at && <span className="mono-meta text-muted-foreground">{ago(now - finding.at * 1000)}</span>}
          </div>
          <Markdown text={textOf(finding)} className="text-[14px] leading-[21px] text-ink-strong" />
          {means && <p className="m-0 text-[12.5px] leading-[18px] text-muted-foreground">{means}</p>}
        </section>
        <div className="border-t border-rule px-3 py-0.5">
          {location && (
            <KeyValue name="Where">
              <PathName path={location} stacked className="text-ink-strong" />
            </KeyValue>
          )}
          <KeyValue name="Found in">
            <span className="flex min-w-0 flex-col">
              {run ? (
                <AddressLink href={runHref(run, task)} title={goal(run)} className="truncate text-ink-strong underline decoration-rule-2 underline-offset-2">
                  {goal(run) ?? finding.run_id ?? 'its run'}
                </AddressLink>
              ) : (
                <span className="text-muted-foreground">A run that is gone</span>
              )}
              {at && <span className="mono-meta text-muted-foreground">{at}</span>}
            </span>
          </KeyValue>
          <KeyValue name="Reviewer">
            <Model spec={finding.reviewer} harness />
            {finding.confidence && <span className="text-[12.5px] text-muted-foreground">{SURE[finding.confidence.toUpperCase()] ?? finding.confidence.toLowerCase()}</span>}
          </KeyValue>
          {seen.length > 1 && (
            <KeyValue name="Again in">
              <ul className="m-0 flex w-full list-none flex-col gap-1 p-0">
                {seen.map((one, i) => (
                  <li key={i} className="flex min-w-0 items-center gap-2 mono-meta">
                    <span className="min-w-0 flex-1 truncate text-ink-2">{[one.task, one.attempt ? `try ${one.attempt}` : null].filter(Boolean).join(' · ') || one.run_id}</span>
                    <span className="flex-none text-muted-foreground">{one.reviewer?.split(':')[0]}</span>
                    <span className="flex-none text-muted-foreground">{one.at ? ago(now - one.at * 1000) : ''}</span>
                  </li>
                ))}
              </ul>
            </KeyValue>
          )}
          {!!finding.tags?.length && (
            <KeyValue name="Tags">
              {finding.tags.map((tag) => (
                <Badge key={tag}>{tag}</Badge>
              ))}
            </KeyValue>
          )}
          {recordedOf(finding).map(({ name, text, href }) => (
            <KeyValue key={name} name={name}>
              <span className={cn('min-w-0 break-words', name === 'Fixed by' && 'font-mono text-[12.5px]')}>{href ? <IssueLink address={href} /> : text}</span>
            </KeyValue>
          ))}
        </div>
      </div>
      <div className="flex-none border-t border-rule px-3 py-2.5 empty:hidden">
        {fpOf(finding) ? <FindingActions project={project.id} repo={repo} id="detail" rows={[finding]} onDone={onChanged} after={inTheDiff} /> : inTheDiff(false)}
      </div>
    </div>
  )
}

const SURE: Record<string, string> = { CONFIRMED: 'confirmed it', PLAUSIBLE: 'finds it plausible', UNSTATED: 'did not say how sure', DECISION: 'leaves it to you' }

const FILES = 8

// WhereTheyAre is the open findings by severity and by file, each a way to list only those.
function WhereTheyAre({ project, rows }: { project: ProjectRow; rows: Finding[] }) {
  const store = useCommands()
  const { filter, setFilter } = useFindingsPick(project.id)
  const open = rows.filter((row) => isOpen(row) && row.kind !== 'shadow')
  const files = tally(open.flatMap((row) => fileOf(row) ?? []))
  const severities = SEVERITIES.map((name, p) => ({ name, p: p as 0 | 1 | 2 | 3, n: open.filter((row) => row.severity === name).length })).filter((s) => s.n > 0)
  if (!open.length) return <Say>{rows.length ? 'Nothing is open here. Pick a finding to read all of it.' : 'No review finding in this project yet.'}</Say>
  const most = Math.max(...severities.map((s) => s.n))
  const top = files[0]?.[1] ?? 0
  return (
    <div data-slot="finding-places" className="h-full min-h-0 overflow-auto">
      <Group title="Open, by severity">
        {severities.map(({ name, p, n }) => (
          <Share
            key={name}
            of={n / most}
            n={n}
            on={filter.severity === name}
            title={`${n} open at ${name}: list only these`}
            onClick={() => setFilter({ ...filter, status: 'open', severity: filter.severity === name ? 'all' : name })}
          >
            <Severity p={p} />
          </Share>
        ))}
      </Group>
      <Group title="Open, by file">
        {files.slice(0, FILES).map(([file, n]) => (
          <Share key={file} of={n / top} n={n} on={filter.text === file} title={`${file}, ${n} open: list only these`} onClick={() => setFilter({ ...filter, status: 'open', text: filter.text === file ? '' : file })}>
            <PathName path={file} />
          </Share>
        ))}
        {files.length > FILES && <li className="px-1.5 pt-1 mono-meta text-muted-foreground">and {files.length - FILES} more files</li>}
      </Group>
      <div className="flex flex-col items-start gap-2 border-t border-rule px-3 py-3 text-[12.5px] leading-[18px] text-muted-foreground">
        <span>Pick a finding to read all of it here, or let a model read them all and propose what to do with each.</span>
        <Button size="sm" variant="outline" onClick={() => store.openPanel('triage')}>
          <Icon name="sparkle" size={13} />
          Triage them
        </Button>
      </div>
    </div>
  )
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="border-b border-rule pb-2 last:border-b-0">
      <h2 className="m-0 px-3 pt-2.5 pb-1 label-small text-muted-foreground">{title}</h2>
      <ul className="m-0 flex list-none flex-col gap-0.5 px-1.5 p-0">{children}</ul>
    </section>
  )
}

// Share is a row whose bar says how much of the most it is.
function Share({ of, n, on, title, onClick, children }: { of: number; n: number; on: boolean; title: string; onClick: () => void; children: ReactNode }) {
  return (
    <li>
      <button
        type="button"
        aria-pressed={on}
        title={title}
        onClick={onClick}
        className={cn('flex w-full min-w-0 cursor-pointer flex-col gap-1 rounded-small px-1.5 py-1 text-left hover:bg-key-hover', on && 'tile-on')}
      >
        <span className="flex w-full min-w-0 items-center gap-2">
          <span className="flex min-w-0 flex-1 items-center">{children}</span>
          <span className="flex-none tabular-nums text-ink-strong">{n}</span>
        </span>
        <i aria-hidden="true" className="block h-1 rounded-r-full bg-muted-foreground/70" style={{ width: `${Math.max(2, of * 100)}%` }} />
      </button>
    </li>
  )
}

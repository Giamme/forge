// The worktree picked in Worktrees: whose it is, where it is and what is in it, why it cannot go when it
// cannot, and the commands forge offers for it. With none picked, how many there are in each state and what
// they take.
import { CommandLine } from '@/components/command-line'
import { PathName } from '@/components/forge/path-name'
import { PathWords } from '@/components/forge/path-words'
import { KeyValue } from '@/components/key-value'
import { Reading } from '@/components/say'
import { ShowKey } from '@/components/show-key'
import { Button } from '@/components/ui/button'
import { useWorktrees, useWorktreesView, type WorktreeRow, type WorktreesView } from '@/lib/housekeeping'
import { useAppStatus, useRuns } from '@/lib/live'
import { sameFolder, type ProjectRow } from '@/lib/projects'
import { runTitle } from '@/lib/runview'
import { ago, useNow } from '@/lib/time'
import { useCommands } from '@/workbench/context'
import { runHref } from '@/workbench/pages'
import { terminalFor } from '@/workbench/terminal-for'
import { AddressLink } from './home-parts'
import { Copy } from './library-parts'
import { usePickedWorktree } from './use-project'
import { worktreeName } from './worktree-name'
import { WorktreeState } from './worktree-parts'

export function WorktreePeek({ project }: { project: ProjectRow }) {
  const { view, failure } = useWorktreesView()
  const { live } = useWorktrees(0)
  const [picked] = usePickedWorktree()
  if (!view || !live.value) return <Reading what="the worktrees" error={live.error} failure={failure} />
  const rows = live.value.rows.filter((row) => sameFolder(row.repo, project.root))
  const row = rows.find((r) => r.path === picked)
  return row ? <WorktreeDetail view={view} row={row} /> : <States view={view} rows={rows} />
}

function WorktreeDetail({ view, row }: { view: WorktreesView; row: WorktreeRow }) {
  const store = useCommands()
  const readOnly = useAppStatus()?.read_only ?? false
  const now = useNow(60_000)
  const run = useRuns().value?.runs.find((r) => r.key === row.run)
  const why = view.blockReason(row)
  const there = row.status !== 'removed' && row.status !== 'missing'
  return (
    <div data-slot="worktree-detail" className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 overflow-auto">
        <section aria-label="The worktree" className="flex flex-col gap-1.5 p-3">
          <h2 className="m-0 font-mono text-panel wrap-anywhere text-ink-strong">{worktreeName(row)}</h2>
          <WorktreeState view={view} row={row} />
          <p className="m-0 text-[12.5px] leading-[18px] text-muted-foreground">
            {view.removable(row) ? 'Its work is over: it can go. Tick it in the list.' : why && why !== view.label(row.status) ? `It cannot go: ${why}.` : null}
          </p>
        </section>
        <div className="border-t border-rule px-3 py-0.5">
          <KeyValue name="Run">
            {run ? (
              <AddressLink href={runHref(run.key, row.task)} className="min-w-0 truncate text-ink-strong underline decoration-rule-2 underline-offset-2">
                {runTitle(run)}
              </AddressLink>
            ) : (
              <span className="text-muted-foreground">{row.run_id ?? "None of forge's"}</span>
            )}
          </KeyValue>
          {row.branch && (
            <KeyValue name="Branch">
              <span className="min-w-0 font-mono text-[12.5px] wrap-anywhere"><PathWords text={row.branch} /></span>
              {row.merged && <span className="text-[12.5px] text-muted-foreground">merged</span>}
            </KeyValue>
          )}
          {row.commit && (
            <KeyValue name="Commit">
              <span className="flex min-w-0 flex-col">
                <span className="truncate" title={row.commit.subject ?? undefined}>
                  {row.commit.subject || 'No message'}
                </span>
                <span className="mono-meta text-muted-foreground">
                  {row.commit.sha.slice(0, 9)}
                  {row.commit.time ? ` · ${ago(now - row.commit.time * 1000)}` : ''}
                </span>
              </span>
            </KeyValue>
          )}
          {typeof row.size === 'number' && <KeyValue name="Size">{view.humanBytes(row.size)}</KeyValue>}
          <KeyValue name="Folder">
            <span className="min-w-0 flex-1">
              <PathName path={row.path} stacked />
            </span>
            <Copy command={row.path} title="The folder">
              Copy
            </Copy>
            {there && <ShowKey path={row.path} what="its folder" className="-ml-1" />}
          </KeyValue>
        </div>
        {row.commands.length > 0 && (
          <section aria-label="Commands for it" className="flex flex-col gap-2 border-t border-rule px-3 pt-2.5 pb-3">
            {row.commands.map((c) => (
              <div key={c.command} className="flex min-w-0 flex-col gap-1">
                <span className="text-[12.5px] text-muted-foreground first-letter:uppercase">{c.label}</span>
                <CommandLine command={c.command} />
              </div>
            ))}
          </section>
        )}
      </div>
      {there && (
        <div className="flex flex-none border-t border-rule px-3 py-2.5">
          <Button size="sm" disabled={readOnly} onClick={() => void terminalFor(store, { dir: row.path })}>
            Open a terminal in it
          </Button>
        </div>
      )}
    </div>
  )
}

// States is how many worktrees are in each state, and what they take.
function States({ view, rows }: { view: WorktreesView; rows: WorktreeRow[] }) {
  const there = rows.filter((row) => row.status !== 'removed')
  const states = view.STATUSES.map((status) => ({ status, held: there.filter((row) => row.status === status) })).filter(({ held }) => held.length > 0)
  const sums = view.totals(rows)
  return (
    <div data-slot="worktree-states" className="flex h-full min-h-0 flex-col overflow-auto">
      <p className="m-0 px-3 pt-3 pb-2 text-[13px] leading-[19px] text-ink-2">
        Each task works in a copy of the repository of its own, a git worktree, so that no two agents write over each other. forge takes it away once its work is merged.
      </p>
      {states.length > 0 && (
        <ul aria-label="Worktrees by state" className="m-0 flex list-none flex-col border-t border-rule px-3 py-0.5">
          {states.map(({ status, held }) => (
            <li key={status} className="flex min-h-8 items-center gap-2 border-b border-rule last:border-b-0">
              <span className="min-w-0 flex-1">
                <WorktreeState view={view} row={{ status }} />
              </span>
              <span className="mono-meta text-muted-foreground">{view.humanBytes(held.reduce((sum, row) => sum + (row.size ?? 0), 0))}</span>
              <span className="w-6 text-right tabular-nums text-ink-strong">{held.length}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="m-0 border-t border-rule px-3 py-2.5 text-[12.5px] text-muted-foreground">
        {sums.onDisk ? `${sums.onDisk} on disk, ${view.humanBytes(sums.bytes)} in all. Pick one to see where it is.` : 'None is on disk now.'}
      </p>
    </div>
  )
}

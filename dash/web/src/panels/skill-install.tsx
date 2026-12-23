// Skill (H3, #342, board 16 right), the pane beside the skills: the installed one picked in the list
// (skill-detail.tsx) while that shows, else the marketplace skill picked, to install for the harnesses ticked.
// The install runs `forge skills install --dry-run` first: the dialog shows every folder it would write
// and what holds each now, and the install itself runs only after that, on a second confirm. A folder
// that holds a skill installed by hand, a link or a changed copy is left as it is unless "Replace" is
// ticked. Files are copied and checked against the index; nothing a skill ships is run.
import { useState } from 'react'
import { CommandLine } from '@/components/command-line'
import { Button } from '@/components/ui/button'
import { useAsk } from '@/lib/ask'
import { defaultHarnesses, useCatalogue, useMarket, usePickedSkill, useSkillsVersion, useSkillsView, type MarketEntry, type SkillsView } from '@/lib/skills'
import { useWorkbench } from '@/workbench/context'
import { Say } from './library-parts'
import { InstalledSkill } from './skill-detail'
import { InstallSummary, RemoveSummary, UpdateSummary } from './skills-parts'

export default function SkillPanel() {
  const front = useWorkbench().frontTab()?.panel
  const [offered] = usePickedSkill()
  return front === 'skills' || (front !== 'skill-market' && !offered) ? <InstalledSkill /> : <MarketSkill />
}

function MarketSkill() {
  const { view, failure } = useSkillsView()
  const [version, changed] = useSkillsVersion()
  const [market] = useMarket(version)
  const [catalogue] = useCatalogue(version)
  const [name, setName] = usePickedSkill()

  if (failure) return <Say alert>{`forge-ui's skills helpers did not load: ${failure}.`}</Say>
  if (!name) return <Say>Pick a skill in the marketplace: what it holds and how it would install show here.</Say>
  if (!view || !market.value) return <Say busy={market.loading}>Reading the marketplace index.</Say>
  const entry = market.value.skills.find((e) => e.name === name)
  if (!entry) return <Say>{`The marketplace lists no skill named ${name} now.`}</Say>
  return (
    <Install
      key={entry.name}
      entry={entry}
      view={view}
      home={market.value.home ?? catalogue.value?.home ?? null}
      start={defaultHarnesses(entry, catalogue.value ?? null, view.HARNESSES)}
      installedHere={catalogue.value?.installed ?? {}}
      onDone={changed}
      onCancel={() => setName('')}
    />
  )
}

function Install({
  entry,
  view,
  home,
  start,
  installedHere,
  onDone,
  onCancel,
}: {
  entry: MarketEntry
  view: SkillsView
  home: string | null
  start: string[]
  installedHere: Record<string, boolean>
  onDone: () => void
  onCancel: () => void
}) {
  const ask = useAsk()
  const [ticked, setTicked] = useState<string[] | null>(null)
  const harnesses = ticked ?? start // which harnesses are here can be known later than the skill is
  const [force, setForce] = useState(false)
  const state = view.marketState(entry)
  const listed = entry.harnesses?.length ? entry.harnesses : view.HARNESSES
  const chosen = view.HARNESSES.filter((h) => harnesses.includes(h))
  const line = ['forge skills install', entry.name, ...chosen.map((h) => `--harness ${h}`), ...(force ? ['--force'] : [])].join(' ')
  const copies = (entry.installed ?? []).filter((c): c is { folder: string; version?: string; commit?: string; readers?: string[] } => typeof (c as { folder?: unknown })?.folder === 'string')

  const install = () =>
    ask({
      title: `Install ${entry.name}${entry.version ? ` ${entry.version}` : ''} for ${chosen.join(', ')}?`,
      text: `Its files are only copied and checked against the index: nothing it ships is run.${force ? ' Folders installed by hand or changed are replaced.' : ''}`,
      action: 'Install',
      dryRun: true,
      destructive: force,
      request: { kind: 'skills.install', name: entry.name, harnesses: chosen, force },
      summary: (s) => <InstallSummary state={s} view={view} home={home} force={force} />,
      onDone,
    })

  return (
    <div data-slot="skill-install" className="flex h-full min-h-0 flex-col overflow-auto">
      <div className="flex flex-col gap-1 px-3 pt-3 pb-2.5">
        <h2 className="m-0 font-mono text-[18px] font-semibold wrap-anywhere text-ink-strong">{entry.name}</h2>
        <span className="mono-meta text-muted-foreground">
          {[entry.repo, entry.version ?? entry.commit?.slice(0, 12), entry.license].filter(Boolean).join(' · ')}
        </span>
        {entry.description && <p className="m-0 line-clamp-4 text-body text-ink">{entry.description}</p>}
        <span className="mono-meta text-muted-foreground">
          {entry.file_count ?? 0} {entry.file_count === 1 ? 'file' : 'files'}, {view.humanBytes(entry.size)}
          {entry.tags?.length ? ` · ${entry.tags.join(', ')}` : ''} · {state.text}
        </span>
      </div>
      {copies.length > 0 && (
        <section className="border-t border-rule px-3 py-2.5">
          <h3 className="m-0 mb-1 label-small text-muted-foreground">Installed here</h3>
          {copies.map((c) => (
            <div key={c.folder} className="mono-code text-ink">
              {view.short(c.folder, home)}: {c.version ?? c.commit?.slice(0, 12)}
              {c.readers?.length ? ` for ${c.readers.join(', ')}` : ''}
            </div>
          ))}
        </section>
      )}
      <fieldset className="m-0 flex flex-col gap-1 border-0 border-t border-rule px-3 py-2.5">
        <legend className="float-left mb-1 label-small text-muted-foreground">For</legend>
        {view.HARNESSES.map((h) => (
          <label key={h} className="flex items-center gap-2 text-body text-ink">
            <input
              type="checkbox"
              checked={harnesses.includes(h)}
              onChange={(e) => setTicked(e.target.checked ? [...harnesses, h] : harnesses.filter((x) => x !== h))}
              className="accent-[var(--fd-route)]"
            />
            {h}
            <span className="mono-meta text-muted-foreground">
              {[installedHere[h] === false ? 'not installed here' : null, listed.includes(h) ? null : 'the index does not list it'].filter(Boolean).join(' · ')}
            </span>
          </label>
        ))}
      </fieldset>
      <label className="flex items-start gap-2 border-t border-rule px-3 py-2.5 text-body text-ink">
        <input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} className="mt-0.5 accent-[var(--fd-route)]" />
        <span>
          Replace folders installed by hand too
          <span className="block mono-meta text-muted-foreground">what is in them now is lost; the dry run names them</span>
        </span>
      </label>
      <section className="border-t border-rule px-3 py-2.5">
        <h3 className="m-0 mb-1 label-small text-muted-foreground">Will run, after its dry run</h3>
        <CommandLine command={line} />
      </section>
      <span className="flex-1" />
      <div className="flex flex-wrap gap-1.5 border-t border-rule px-3 py-2.5">
        <Button size="sm" disabled={!entry.commit || !chosen.length} onClick={install}>
          {state.state === 'none' ? 'Install' : 'Install for these'}
        </Button>
        {state.state === 'outdated' && (
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              ask({
                title: `Update ${entry.name} to ${entry.version ?? 'the new version'}?`,
                text: 'A copy changed since it was installed is left as it is.',
                action: 'Update',
                request: { kind: 'skills.update', names: [entry.name] },
                summary: (s) => <UpdateSummary state={s} view={view} home={home} />,
                onDone,
              })
            }
          >
            Update
          </Button>
        )}
        {state.state !== 'none' && (
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              ask({
                title: `Remove ${entry.name}${copies.length ? ` (${copies.map((c) => view.short(c.folder, home)).join(', ')})` : ''}?`,
                text: 'Every harness that reads those folders stops loading it.',
                action: 'Remove',
                destructive: true,
                request: { kind: 'skills.remove', name: entry.name },
                summary: (s) => <RemoveSummary state={s} view={view} home={home} />,
                onDone,
              })
            }
          >
            Remove
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  )
}

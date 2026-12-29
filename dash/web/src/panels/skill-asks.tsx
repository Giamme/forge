// What the marketplace's cards and the Skill pane beside them ask for alike: an install, whose dry run comes first and names
// every folder it would write, and an update.
import type { Ask } from '@/lib/ask'
import type { MarketEntry, SkillsView } from '@/lib/skills'
import { InstallSummary, UpdateSummary } from './skills-parts'

interface Place {
  view: SkillsView
  home: string | null
  onDone: () => void
}

export function installAsk(entry: MarketEntry, harnesses: string[], force: boolean, { view, home, onDone }: Place): Ask {
  return {
    title: `Install ${entry.name}${entry.version ? ` ${entry.version}` : ''} for ${harnesses.join(', ')}?`,
    text: `Its files are only copied and checked against the index: nothing it ships is run.${force ? ' Folders installed by hand or changed are replaced.' : ''}`,
    action: 'Install',
    dryRun: true,
    destructive: force,
    request: { kind: 'skills.install', name: entry.name, harnesses, force },
    summary: (state) => <InstallSummary state={state} view={view} home={home} force={force} />,
    onDone,
  }
}

export function updateAsk(entry: MarketEntry, { view, home, onDone }: Place): Ask {
  return {
    title: `Update ${entry.name} to ${entry.version ?? 'the new version'}?`,
    text: 'A copy changed since it was installed is left as it is.',
    action: 'Update',
    request: { kind: 'skills.update', names: [entry.name] },
    summary: (state) => <UpdateSummary state={state} view={view} home={home} />,
    onDone,
  }
}

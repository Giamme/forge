// Problems, a tab of an extension's page: all that is wrong with it, by what it means. What is wrong in its
// files stops it; a call the app refused, or a key it did not get, does not.
import { Empty, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { useExtensionProblems, type ExtensionProblems } from '@/lib/extension-problems'
import { NoExtension, Section } from './extension-parts'
import { ProblemKeys, ProblemList } from './extension-problem-list'
import { Bar } from './library-parts'
import { useExtensionHere } from './use-extension'

const KINDS: { of: 'files' | 'refused' | 'notGiven'; title: string; about: string }[] = [
  { of: 'files', title: 'In its files', about: 'These stop it. The app reads the folder again each time a file in it is saved.' },
  { of: 'refused', title: 'Calls the app refused', about: 'It asked for something its card does not allow, or asked too fast. The rest of it runs.' },
  { of: 'notGiven', title: 'Asked for and not given', about: 'It runs without these.' },
]

const NONE: ExtensionProblems = { files: [], refused: [], notGiven: [], count: 0 }

export default function ExtensionProblemsPanel() {
  const here = useExtensionHere()
  const e = here.extension
  const problems = useExtensionProblems(e)
  if (!e) return <NoExtension here={here} what="problems" />
  if (!problems.count)
    return (
      <Empty className="h-full">
        <EmptyIcon name="check" />
        <EmptyTitle>No problem</EmptyTitle>
        <EmptyDescription>The app checks {e.name} each time its files change, and keeps the calls it refused here.</EmptyDescription>
      </Empty>
    )
  return (
    <div data-slot="extension-problems" className="flex h-full min-h-0 flex-col">
      <Bar>
        <span className="text-body text-ink">
          {problems.count} {problems.count === 1 ? 'problem' : 'problems'}
          {problems.files.length > 0 && ', and it cannot run until its files are right'}
        </span>
        <span className="ml-auto flex flex-wrap items-center gap-1.5">
          <ProblemKeys extension={e} problems={problems} building={here.building} readOnly={here.readOnly} />
        </span>
      </Bar>
      <div data-scroll-key="extension-problems" className="flex min-h-0 flex-1 flex-col gap-6 overflow-auto px-4 py-4">
        {KINDS.filter((kind) => problems[kind.of].length > 0).map((kind) => (
          <Section key={kind.of} title={kind.title} count={problems[kind.of].length} about={kind.about}>
            <ProblemList problems={{ ...NONE, [kind.of]: problems[kind.of] }} />
          </Section>
        ))}
      </div>
    </div>
  )
}

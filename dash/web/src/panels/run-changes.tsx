// Changes, a tab of the run page (Z12): the diff, with the files the run touched beside it (by how many
// tasks, in how many tries, and the findings that name them). A file there opens in the diff.
import DiffPanel from './diff'
import FilesPanel from './files'

export default function RunChangesPanel() {
  return (
    <div data-slot="run-changes" className="flex h-full min-h-0">
      <section aria-label="The diff" className="min-h-0 min-w-0 flex-1">
        <DiffPanel />
      </section>
      <section aria-label="Files touched" className="min-h-0 w-[clamp(230px,28%,340px)] flex-none border-l border-rule">
        <FilesPanel />
      </section>
    </div>
  )
}

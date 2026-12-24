// Changes, a tab of the run page (Z12): what the run changed, the whole of it first (panels/diff.tsx). Which files it
// touched, by how many tasks and in how many tries, is the Files panel, for any page (Add panel).
import DiffPanel from './diff'

export default function RunChangesPanel() {
  return (
    <section data-slot="run-changes" aria-label="The diff" className="h-full min-h-0">
      <DiffPanel />
    </section>
  )
}

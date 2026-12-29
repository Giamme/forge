// Selected run (board 13, right): the run picked in All runs, summed up.
import { useSelection } from '@/workbench/context'
import { RunPeek } from './run-peek'

export default function SelectedRunPanel() {
  const [picked] = useSelection()
  return <RunPeek run={picked.run} />
}

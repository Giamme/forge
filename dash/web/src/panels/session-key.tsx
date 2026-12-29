// The key that opens the Session panel on the picked task (F3): its dwarf's and its reviewer's output,
// and the line to steer it. Tasks and the Run map carry it.
import { Icon } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { useCommands } from '@/workbench/context'

export function SessionKey({ task }: { task: string | null }) {
  const commands = useCommands()
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={!task}
      title={task ? `What ${task}'s dwarf and reviewer say, and a line to steer it` : 'Pick a task first'}
      onClick={() => commands.openPanel('session')}
    >
      <Icon name="term" size={14} />
      Session
    </Button>
  )
}

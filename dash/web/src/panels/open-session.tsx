// OpenSession is the key that starts a harness as you would yourself: its own CLI in a terminal of the app, in a
// folder and with a model you choose, on the Terminals page. One place asks for both (the Terminals launcher).
import { useState, type ComponentProps } from 'react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useCommands } from '@/workbench/context'
import { tileFor } from '@/workbench/terminal-for'
import { Launcher } from './terminal-launcher'

export function OpenSession({ harness, disabled = false, onPick, children, ...props }: { harness: string; disabled?: boolean; onPick?: () => void } & Pick<ComponentProps<typeof Button>, 'size' | 'variant' | 'children' | 'aria-label'>) {
  const store = useCommands()
  const [open, setOpen] = useState(false)
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) onPick?.()
        setOpen(next)
      }}
    >
      <PopoverTrigger disabled={disabled} title={disabled ? 'Read-only: no terminal opens' : undefined} onClick={(event) => event.stopPropagation()} render={<Button {...props} />}>
        {children}
      </PopoverTrigger>
      <PopoverContent aria-label={`Open a ${harness} session`} align="end" className="w-64" onClick={(event) => event.stopPropagation()}>
        <Launcher
          disabled={disabled}
          only={harness}
          onOpen={(launch) => {
            setOpen(false)
            void tileFor(store, { harness, dir: launch.dir, model: launch.model })
          }}
        />
      </PopoverContent>
    </Popover>
  )
}

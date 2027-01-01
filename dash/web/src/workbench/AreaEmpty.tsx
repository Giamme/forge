// An area's empty state (Z29), from its copy in area-empty.ts.
import { Icon } from '@/components/icons'
import { Button, buttonVariants } from '@/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { cn } from '@/lib/utils'
import { AREA_EMPTY } from './area-empty'
import { useCommands } from './context'
import { AREAS, type AreaId } from './pages'

// AreaEmpty is an area's empty state: in a page (a panel's body) or, compact, in its sidebar, without the text that the
// page beside it has.
export function AreaEmpty({ area, compact = false, className }: { area: AreaId; compact?: boolean; className?: string }) {
  const commands = useCommands()
  const say = AREA_EMPTY[area]
  if (!say) return null
  return (
    <Empty data-area={area} compact={compact} className={cn(compact && 'px-2', className)}>
      <EmptyIcon name={AREAS.find((a) => a.id === area)?.icon ?? 'blocks'} />
      <EmptyTitle className={cn(compact && 'text-[13px]')}>{say.title}</EmptyTitle>
      {!compact && <EmptyDescription>{say.text}</EmptyDescription>}
      <EmptyContent>
        {say.actions.map((action, index) => {
          const look = { size: 'sm', variant: index === 0 && !compact ? 'default' : 'outline' } as const
          const face = (
            <>
              <Icon name={action.icon} size={14} />
              {action.label}
            </>
          )
          return 'href' in action ? (
            <a key={action.label} href={action.href} className={buttonVariants(look)}>
              {face}
            </a>
          ) : (
            <Button key={action.label} {...look} onClick={() => ('begins' in action ? commands.begin() : commands.setOpeningFolder(true))}>
              {face}
            </Button>
          )
        })}
      </EmptyContent>
    </Empty>
  )
}

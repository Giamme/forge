// An area's empty state (Z29), from its copy in area-empty.ts.
import { Icon } from '@/components/icons'
import { buttonVariants } from '@/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { cn } from '@/lib/utils'
import { AREA_EMPTY } from './area-empty'
import { AREAS, type AreaId } from './pages'

// AreaEmpty is an area's empty state: in a page (a panel's body) or, compact, in its sidebar.
export function AreaEmpty({ area, compact = false, className }: { area: AreaId; compact?: boolean; className?: string }) {
  const say = AREA_EMPTY[area]
  if (!say) return null
  return (
    <Empty data-area={area} compact={compact} className={cn(compact && 'px-2', className)}>
      <EmptyIcon name={AREAS.find((a) => a.id === area)?.icon ?? 'blocks'} />
      <EmptyTitle className={cn(compact && 'text-[13px]')}>{say.title}</EmptyTitle>
      <EmptyDescription className={cn(compact && 'text-[12px] leading-5 text-muted-foreground')}>{say.text}</EmptyDescription>
      <EmptyContent>
        {say.actions.map((action, index) => (
          // A link, not a button: it goes to an address.
          <a key={action.href} href={action.href} className={buttonVariants({ size: 'sm', variant: index === 0 && !compact ? 'default' : 'outline' })}>
            <Icon name={action.icon} size={14} />
            {action.label}
          </a>
        ))}
      </EmptyContent>
    </Empty>
  )
}

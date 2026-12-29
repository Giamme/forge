import { Icon } from '@/components/icons'

// CrumbMark stands between two names of where one is, in the page header. It goes with the name before it, where that has gone
// for want of room (head-room.ts).
export function CrumbMark() {
  return (
    <span aria-hidden="true" className="flex flex-none text-muted-foreground [[data-gone=whole]+*>&]:hidden">
      <Icon name="chev-r" size={12} />
    </span>
  )
}

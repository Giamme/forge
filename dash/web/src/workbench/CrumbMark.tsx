import { Icon } from '@/components/icons'

// CrumbMark stands between two names of where one is, in the page header.
export function CrumbMark() {
  return (
    <span aria-hidden="true" className="flex flex-none text-muted-foreground">
      <Icon name="chev-r" size={12} />
    </span>
  )
}

// PathName is a file's path in a list that is narrow: its name first, then the folder it is in, which gives
// way when there is no room. In the document the path is whole and in order, for who hears or copies it.
import { cn } from '@/lib/utils'

export function PathName({ path, stacked, className }: { path: string; stacked?: boolean; className?: string }) {
  const cut = path.lastIndexOf('/') + 1
  const folder = path.slice(0, cut)
  return (
    <span className={cn('flex min-w-0 font-mono text-[12.5px] leading-4', stacked ? 'flex-col' : 'items-baseline gap-2', className)} title={path}>
      {folder && <span className={cn('order-2 truncate text-[11.5px] text-muted-foreground', !stacked && 'min-w-0 flex-1')}>{folder}</span>}
      <span className={cn('order-1 truncate', !stacked && 'max-w-full flex-none')}>{path.slice(cut)}</span>
    </span>
  )
}

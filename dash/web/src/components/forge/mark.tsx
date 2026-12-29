// Forge's mark: the ember of the app's icon, the one warm thing in the frame. It glows while runs are at work.
import { cn } from '@/lib/utils'

export interface MarkProps extends React.ComponentProps<'svg'> {
  size?: number
  lit?: boolean
}

export function Mark({ size = 24, lit = false, className, ...props }: MarkProps) {
  return (
    <svg
      data-slot="mark"
      data-lit={lit || undefined}
      aria-hidden="true"
      focusable="false"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className={cn('flex-none overflow-visible transition-[filter] duration-(--fd-motion-slow)', lit && 'drop-shadow-[0_0_6px_var(--fd-mark)]', className)}
      {...props}
    >
      <path d="M12 11.9v9.6l-8.5-4.7V7.2z" fill="color-mix(in oklab, var(--fd-mark) 80%, black)" />
      <path d="M12 2.5l8.5 4.7-8.5 4.7-8.5-4.7z" fill="color-mix(in oklab, var(--fd-mark) 50%, white)" />
      <path d="M12 11.9l8.5-4.7v9.6L12 21.5z" fill="var(--fd-mark)" />
    </svg>
  )
}

// Brand is the mark with the app's name beside it, for a page without the bar.
export function Brand({ className, ...props }: React.ComponentProps<'span'>) {
  return (
    <span data-slot="brand" className={cn('inline-flex items-center gap-2 text-panel text-ink-strong', className)} {...props}>
      <Mark size={22} />
      Forge
    </span>
  )
}

// A banner at the top of a panel or of the workbench (board 21): a lamp, a short strong line that
// names the state, the detail after it, and at most one key. Warn tints the ground amber; other news
// keeps the plain ground and lets the lamp say how bad it is.
import type * as React from 'react'
import { cn } from '@/lib/utils'

export interface BannerProps extends Omit<React.ComponentProps<'div'>, 'title'> {
  lamp: React.ReactNode
  title: React.ReactNode
  action?: React.ReactNode
  tone?: 'plain' | 'warn'
}

export function Banner({ lamp, title, action, tone = 'plain', className, children, ...props }: BannerProps) {
  return (
    <div
      data-slot="banner"
      data-tone={tone}
      className={cn(
        'flex items-center gap-2 rounded-md border px-3 py-[9px] text-body text-ink select-text',
        tone === 'warn' ? 'border-warn-rule bg-warn-wash' : 'border-rule-2 bg-module-2',
        className,
      )}
      {...props}
    >
      {lamp}
      <span className="min-w-0 flex-1">
        <span className="font-semibold text-ink-strong">{title}</span>
        {children && <> {children}</>}
      </span>
      {action}
    </div>
  )
}

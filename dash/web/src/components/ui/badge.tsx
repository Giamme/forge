// shadcn's Badge (Base UI build), as Forge's chip: one small fact about an item (a dependency, a skill).
// `warn` is the one caution fact on a row. Rendered as a button with aria-pressed it is a toggle chip;
// severities are the Severity part (components/forge/severity.tsx).
import { mergeProps } from '@base-ui/react/merge-props'
import { useRender } from '@base-ui/react/use-render'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const badgeVariants = cva(
  'inline-flex h-5 w-fit shrink-0 items-center gap-1.5 overflow-hidden whitespace-nowrap rounded-small border px-1.5 text-[12px] [&>svg]:pointer-events-none',
  {
    variants: {
      variant: {
        default: 'border-transparent bg-module-2 tabular-nums text-ink-2',
        label: 'border-transparent bg-module-2 label-small text-[12px] text-ink-2',
        warn: 'border-warn-rule bg-transparent label-small text-[12px] text-warn-ink',
        toggle:
          'cursor-pointer border-rule bg-transparent text-ink-2 transition-colors hover:bg-key-hover hover:text-ink-strong aria-pressed:border-transparent aria-pressed:tile-on',
      },
    },
    defaultVariants: { variant: 'default' },
  },
)

function Badge({
  className,
  variant = 'default',
  render,
  ...props
}: useRender.ComponentProps<'span'> & VariantProps<typeof badgeVariants>) {
  return useRender({
    defaultTagName: 'span',
    props: mergeProps<'span'>({ className: cn(badgeVariants({ variant }), className) }, props),
    render,
    state: { slot: 'badge', variant },
  })
}

export { Badge, badgeVariants }

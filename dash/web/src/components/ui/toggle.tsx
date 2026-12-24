// shadcn's Toggle (Base UI build), as Forge's push button: one switch that stays down, as high as the keys beside it.
// Inside a ToggleGroup it is one button of a bank, and lower by the bank's edge (--bank-edge), so that the bank as a whole
// is as high as those keys.
import { Toggle as TogglePrimitive } from '@base-ui/react/toggle'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const toggleVariants = cva(
  'relative inline-flex shrink-0 cursor-pointer items-center justify-center gap-[7px] whitespace-nowrap rounded-small border-0 bg-transparent text-ink-2 transition-[color,background-color,box-shadow] select-none hover:text-ink-strong data-pressed:text-ink-strong disabled:cursor-default disabled:text-muted-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default: 'data-pressed:tile-on',
        outline: 'rounded-key border border-rule-2 hover:bg-key-hover data-pressed:tile-on-edge data-pressed:hover:bg-key-hover',
        // One of a bank: the bank's own tile stands under the one that is on (glide.tsx).
        bank: '',
        // Its icon says that it is on.
        plain: 'text-muted-foreground hover:bg-key-hover data-pressed:text-ink-2 data-pressed:hover:text-ink-strong',
      },
      size: {
        default: 'h-[calc(var(--spacing-key)-var(--bank-edge,0px))] px-[9px] label-key',
        sm: 'h-[calc(var(--spacing-key-small)-var(--bank-edge,0px))] px-2 label-key text-[12px]',
        icon: 'size-[calc(var(--spacing-key-small)-var(--bank-edge,0px))] p-0',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
)

function Toggle({
  className,
  variant = 'default',
  size = 'default',
  ...props
}: TogglePrimitive.Props & VariantProps<typeof toggleVariants>) {
  return <TogglePrimitive data-slot="toggle" className={cn(toggleVariants({ variant, size }), className)} {...props} />
}

export { Toggle, toggleVariants }

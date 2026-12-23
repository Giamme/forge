// shadcn's Toggle (Base UI build), as Forge's push button: one switch that stays down. Inside a
// ToggleGroup it is one button of a bank.
import { Toggle as TogglePrimitive } from '@base-ui/react/toggle'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const toggleVariants = cva(
  'relative inline-flex shrink-0 cursor-pointer items-center justify-center gap-[7px] whitespace-nowrap rounded-small border-0 bg-transparent text-ink-2 transition-[color,background-color,box-shadow] select-none hover:text-ink-strong data-pressed:text-ink-strong disabled:cursor-not-allowed disabled:text-muted-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default: 'data-pressed:tile-on',
        outline: 'border border-rule-2 data-pressed:tile-on',
        // One of a bank: the bank's own tile stands under the one that is on (glide.tsx).
        bank: '',
        // Its icon says that it is on.
        plain: 'text-muted-foreground hover:bg-key-hover data-pressed:text-ink-2 data-pressed:hover:text-ink-strong',
      },
      size: {
        default: 'h-[26px] px-[9px] label-key',
        sm: 'h-[22px] px-2 label-key text-[12px]',
        icon: 'h-[26px] w-[26px] p-0',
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

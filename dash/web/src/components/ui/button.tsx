// shadcn's Button (Base UI build), as Forge's key cap: a verb in sentence case. `default` is the primary key
// (at most one per panel), `outline` the plain key, `ghost` the quiet icon or text button, `glass`
// the quiet button on glass (a terminal), and `destructive` a key that removes something. Sizes: `lg` for the one primary
// key of a panel, `sm` for keys in rows and panel headers, `icon*` for icon buttons (give them an aria-label), of which
// `icon` stands beside a field of a form. A key that switches something (aria-pressed) stands in a tile with a ring while
// it is on; one that is off for now is dim, or has no fill. A key answers the hand at once: its ground under the pointer,
// and it gives a little while it is pressed.
import { Button as ButtonPrimitive } from '@base-ui/react/button'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const buttonVariants = cva(
  'group/button inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap select-none box-border border no-underline transition-[color,background-color,border-color,box-shadow,scale] active:scale-[0.98] disabled:active:scale-100 [&_svg]:pointer-events-none [&_svg]:shrink-0 disabled:cursor-default data-disabled:cursor-default',
  {
    variants: {
      variant: {
        default:
          'border-(--fd-primary-line) bg-(--fd-primary-fill) text-(--fd-primary-text) shadow-key hover:brightness-95 disabled:border-rule-2 disabled:bg-transparent disabled:text-muted-foreground disabled:shadow-none',
        outline:
          'border-rule-2 bg-key text-ink shadow-key hover:bg-key-hover aria-pressed:border-ink-2 aria-pressed:bg-key-hover aria-pressed:text-ink-strong aria-pressed:shadow-none data-popup-open:bg-key-hover disabled:bg-transparent disabled:text-muted-foreground disabled:shadow-none',
        secondary:
          'border-rule-2 bg-key text-ink shadow-key hover:bg-key-hover disabled:bg-transparent disabled:text-muted-foreground disabled:shadow-none',
        ghost:
          'border-transparent bg-transparent text-ink-2 hover:bg-key-hover hover:text-ink-strong aria-pressed:tile-on-edge data-popup-open:bg-key-hover data-popup-open:text-ink-strong disabled:bg-transparent disabled:text-muted-foreground disabled:opacity-45',
        glass:
          'border-transparent bg-transparent text-glass-dim hover:bg-glass-off hover:text-glass-ink aria-pressed:bg-glass-off aria-pressed:text-glass-ink disabled:text-glass-off disabled:hover:bg-transparent',
        destructive:
          'border-lamp-red bg-key text-alert-ink shadow-key hover:bg-key-hover disabled:border-rule-2 disabled:bg-transparent disabled:text-muted-foreground disabled:shadow-none',
        link: 'h-auto border-transparent bg-transparent p-0 text-ink-2 underline-offset-2 hover:text-ink-strong hover:underline',
      },
      size: {
        default: 'h-key rounded-key px-[11px] label-key',
        lg: 'h-key-large rounded-key px-[18px] label-key text-[14px]',
        sm: 'h-key-small rounded-key px-2 label-key text-[12px]',
        icon: 'size-key rounded-key p-0',
        'icon-sm': 'size-key-small rounded-small p-0',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
)

function Button({
  className,
  variant = 'default',
  size = 'default',
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  )
}

export { Button, buttonVariants }

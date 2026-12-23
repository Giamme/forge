// shadcn's Input (Base UI build), as Forge's field. `lg` is the one field a panel is about (the goal of
// a new run). Ids, repos and model specs take the mono face (className="font-mono"). Mark a refused
// value with aria-invalid and say why under it (FieldError).
import { Input as InputPrimitive } from '@base-ui/react/input'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const fieldVariants = cva(
  'box-border min-w-0 rounded-key border border-rule-2 bg-field text-ink caret-lamp-amber outline-none transition-[border-color,box-shadow] placeholder:text-muted-foreground focus-visible:border-route focus-visible:ring-3 focus-visible:ring-route/20 aria-invalid:border-lamp-red disabled:cursor-not-allowed disabled:text-muted-foreground',
  {
    variants: {
      size: {
        default: 'h-key px-2.5 text-[13px]',
        sm: 'h-[26px] px-2 text-[12px]',
        lg: 'h-key-large px-3 text-[15px] text-ink-strong',
      },
    },
    defaultVariants: { size: 'default' },
  },
)

function Input({
  className,
  size = 'default',
  ...props
}: Omit<InputPrimitive.Props, 'size'> & VariantProps<typeof fieldVariants>) {
  return <InputPrimitive data-slot="input" className={cn(fieldVariants({ size }), className)} {...props} />
}

export { Input, fieldVariants }

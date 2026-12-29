// shadcn's Input (Base UI build), as Forge's field. `lg` is the one field a panel is about (the goal of
// a new run). `code` is for what is no word: an id, a path, a model's spec. It is in the mono face, and nobody
// corrects its spelling. Mark a refused value with aria-invalid and say why under it (FieldError).
import { Input as InputPrimitive } from '@base-ui/react/input'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const fieldVariants = cva(
  'box-border min-w-0 rounded-key border border-rule-2 bg-field text-ink caret-lamp-amber outline-none transition-[border-color,box-shadow] placeholder:text-muted-foreground focus-visible:border-route focus-visible:ring-3 focus-visible:ring-route/20 aria-invalid:border-lamp-red disabled:cursor-default disabled:text-muted-foreground',
  {
    variants: {
      size: {
        default: 'h-key px-2.5 text-[13px]',
        sm: 'h-key-small px-2 text-[12px]',
        lg: 'h-key-large px-3 text-[15px] text-ink-strong',
      },
    },
    defaultVariants: { size: 'default' },
  },
)

const AS_TYPED = { spellCheck: false, autoComplete: 'off', autoCorrect: 'off', autoCapitalize: 'off' } as const

function Input({
  className,
  size = 'default',
  code,
  ...props
}: Omit<InputPrimitive.Props, 'size'> & VariantProps<typeof fieldVariants> & { code?: boolean }) {
  return <InputPrimitive data-slot="input" className={cn(fieldVariants({ size }), code && 'font-mono', className)} {...(code && AS_TYPED)} {...props} />
}

export { AS_TYPED, Input, fieldVariants }

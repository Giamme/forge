// shadcn's Field: a label above its control (or beside it, `orientation="horizontal"`, in a toolbar
// row), an optional description, and the reason a value was refused.
import type * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'
import { Label } from './label'

const fieldVariants = cva('flex min-w-0 gap-1', {
  variants: {
    orientation: {
      vertical: 'flex-col',
      horizontal: 'flex-row items-center gap-1.5',
    },
  },
  defaultVariants: { orientation: 'vertical' },
})

function Field({ className, orientation = 'vertical', ...props }: React.ComponentProps<'div'> & VariantProps<typeof fieldVariants>) {
  return (
    <div
      role="group"
      data-slot="field"
      data-orientation={orientation}
      className={cn(fieldVariants({ orientation }), className)}
      {...props}
    />
  )
}

function FieldLabel(props: React.ComponentProps<typeof Label>) {
  return <Label data-slot="field-label" {...props} />
}

function FieldDescription({ className, ...props }: React.ComponentProps<'p'>) {
  return <p data-slot="field-description" className={cn('m-0 text-[12px] text-muted-foreground', className)} {...props} />
}

function FieldError({ className, children, ...props }: React.ComponentProps<'p'>) {
  if (!children) return null
  return (
    <p role="alert" data-slot="field-error" className={cn('m-0 text-[12px] text-alert-ink', className)} {...props}>
      {children}
    </p>
  )
}

function FieldGroup({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="field-group" className={cn('flex flex-wrap items-end gap-3', className)} {...props} />
}

export { Field, FieldLabel, FieldDescription, FieldError, FieldGroup }

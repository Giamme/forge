// shadcn's Table, as Forge's: label-small column heads, lines under cells and never around them, the
// selected row raised. A wide table scrolls inside its panel. (Sorting and hiding columns is the data
// grid's job, #316.)
import type * as React from 'react'
import { cn } from '@/lib/utils'

function Table({ className, ...props }: React.ComponentProps<'table'>) {
  return (
    <div data-slot="table-container" className="relative w-full overflow-x-auto">
      <table data-slot="table" className={cn('w-full border-separate border-spacing-0 text-left', className)} {...props} />
    </div>
  )
}

function TableHeader(props: React.ComponentProps<'thead'>) {
  return <thead data-slot="table-header" {...props} />
}

function TableBody(props: React.ComponentProps<'tbody'>) {
  return <tbody data-slot="table-body" {...props} />
}

function TableFooter({ className, ...props }: React.ComponentProps<'tfoot'>) {
  return <tfoot data-slot="table-footer" className={cn('bg-module-2', className)} {...props} />
}

// presses is for a row that can be pressed anywhere, to open it or to pick it: it answers to the pointer, as one of the
// data grid does.
function TableRow({ presses, className, ...props }: React.ComponentProps<'tr'> & { presses?: boolean }) {
  return (
    <tr
      data-slot="table-row"
      className={cn(
        presses && 'cursor-pointer hover:[&>td]:bg-module-2/60 hover:[&>th]:bg-module-2/60',
        'aria-selected:[&>td]:bg-module-2 aria-selected:[&>th]:bg-module-2',
        className,
      )}
      {...props}
    />
  )
}

function TableHead({ className, ...props }: React.ComponentProps<'th'>) {
  return (
    <th
      data-slot="table-head"
      className={cn(
        'border-b border-rule px-2.5 py-[7px] align-middle font-normal [thead_&]:label-small [thead_&]:text-muted-foreground',
        className,
      )}
      {...props}
    />
  )
}

function TableCell({ className, ...props }: React.ComponentProps<'td'>) {
  return <td data-slot="table-cell" className={cn('border-b border-rule px-2.5 py-[7px] align-middle', className)} {...props} />
}

function TableCaption({ className, ...props }: React.ComponentProps<'caption'>) {
  return <caption data-slot="table-caption" className={cn('caption-bottom py-2 text-[12px] text-muted-foreground', className)} {...props} />
}

export { Table, TableBody, TableCaption, TableCell, TableFooter, TableHead, TableHeader, TableRow }

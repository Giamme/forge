// shadcn's Item, as Forge's list row: lamp first, one bright name (ItemTitle), meta in mono, at most
// one key. The whole row is the target: render it as a link or button with `render`. The selected row
// (aria-current) has the raised ground and a route bar on its left edge.
import type * as React from 'react'
import { mergeProps } from '@base-ui/react/merge-props'
import { useRender } from '@base-ui/react/use-render'
import { cn } from '@/lib/utils'

function ItemGroup({ className, ...props }: React.ComponentProps<'div'>) {
  return <div role="list" data-slot="item-group" className={cn('flex flex-col', className)} {...props} />
}

function Item({ className, render, ...props }: useRender.ComponentProps<'div'>) {
  return useRender({
    defaultTagName: 'div',
    render,
    props: mergeProps<'div'>(
      {
        className: cn(
          'flex min-h-row items-center gap-2 border-b border-rule px-3 text-ink-2 no-underline outline-none last:border-b-0 aria-[current=page]:bg-module-2 aria-[current=page]:shadow-[inset_0_0_0_1px_var(--fd-rule-2)] aria-[current=true]:bg-module-2 aria-[current=true]:shadow-[inset_0_0_0_1px_var(--fd-rule-2)] [a&]:cursor-pointer [a&]:hover:bg-module-2 [button&]:w-full [button&]:cursor-pointer [button&]:border-x-0 [button&]:border-t-0 [button&]:bg-transparent [button&]:text-left [button&]:hover:bg-module-2',
          className,
        ),
      },
      props,
    ),
    state: { slot: 'item' },
  })
}

function ItemMedia({ className, ...props }: React.ComponentProps<'span'>) {
  return <span data-slot="item-media" className={cn('inline-flex shrink-0 items-center', className)} {...props} />
}

function ItemContent({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="item-content" className={cn('flex min-w-0 flex-1 flex-col gap-0.5 py-1.5', className)} {...props} />
}

function ItemTitle({ className, ...props }: React.ComponentProps<'span'>) {
  return <span data-slot="item-title" className={cn('truncate text-row text-ink-strong', className)} {...props} />
}

function ItemDescription({ className, ...props }: React.ComponentProps<'span'>) {
  return <span data-slot="item-description" className={cn('truncate mono-meta text-muted-foreground', className)} {...props} />
}

function ItemActions({ className, ...props }: React.ComponentProps<'span'>) {
  return <span data-slot="item-actions" className={cn('ml-auto inline-flex shrink-0 items-center gap-1.5', className)} {...props} />
}

export { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle }

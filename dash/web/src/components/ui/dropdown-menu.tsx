// shadcn's Dropdown Menu (Base UI build), as Forge's menu: the raised ground and the pop shadow, section
// labels in label-small, shortcuts in mono on the right, a lamp only when it says something (the current
// layout). Closes on Esc and on a click outside.
import type * as React from 'react'
import { Menu as MenuPrimitive } from '@base-ui/react/menu'
import { Icon } from '@/components/icons'
import { KeysGoHome } from '@/lib/keys-home'
import { cn } from '@/lib/utils'
import { usePopupHome } from './popup-home'

function DropdownMenu(props: MenuPrimitive.Root.Props) {
  return <MenuPrimitive.Root data-slot="dropdown-menu" {...props} />
}

function DropdownMenuTrigger(props: MenuPrimitive.Trigger.Props) {
  return <MenuPrimitive.Trigger data-slot="dropdown-menu-trigger" {...props} />
}

// The room that is there is measured on the page, which is not scaled as the menu itself is.
const popup =
  'z-50 flex max-h-[calc(var(--available-height)/var(--fd-zoom,0.9))] min-w-48 origin-(--transform-origin) flex-col overflow-x-hidden overflow-y-auto rounded-panel border border-rule-2 bg-module-2 [--tile-fill:var(--fd-key-hover)] p-1 text-ink-strong shadow-pop outline-none opens one-column'

// Where the tick of an entry is: the place of an icon, so that both stand in one line.
const mark = 'pointer-events-none absolute left-2 inline-flex size-3.5 items-center justify-center'

// A menu at a point is sticky: where it fits neither under the point nor over it, it lies beside it, whole. Without that
// it is cut to the larger of the two rooms, and nothing says that there is more of it.
function DropdownMenuContent({
  align = 'start',
  alignOffset = 0,
  side = 'bottom',
  sideOffset = 4,
  sticky,
  anchor,
  container,
  className,
  ...props
}: MenuPrimitive.Popup.Props &
  Pick<MenuPrimitive.Positioner.Props, 'align' | 'alignOffset' | 'side' | 'sideOffset' | 'sticky' | 'anchor'> &
  Pick<MenuPrimitive.Portal.Props, 'container'>) {
  const home = usePopupHome()
  return (
    <MenuPrimitive.Portal container={container ?? home}>
      <KeysGoHome />
      <MenuPrimitive.Positioner
        className="isolate z-50 outline-none"
        anchor={anchor}
        align={align}
        alignOffset={alignOffset}
        side={side}
        sideOffset={sideOffset}
        sticky={sticky}
      >
        <MenuPrimitive.Popup data-slot="dropdown-menu-content" className={cn(popup, className)} {...props} />
      </MenuPrimitive.Positioner>
    </MenuPrimitive.Portal>
  )
}

function DropdownMenuGroup(props: MenuPrimitive.Group.Props) {
  return <MenuPrimitive.Group data-slot="dropdown-menu-group" {...props} />
}

function DropdownMenuLabel({ className, ...props }: MenuPrimitive.GroupLabel.Props) {
  return (
    <MenuPrimitive.GroupLabel
      data-slot="dropdown-menu-label"
      className={cn('px-2 pt-2 pb-1 label-small text-muted-foreground', className)}
      {...props}
    />
  )
}

const item =
  'relative flex min-h-[29px] cursor-default items-center gap-2 rounded-small px-2 text-[13px] text-ink-strong no-underline outline-none select-none data-disabled:pointer-events-none data-disabled:text-muted-foreground data-highlighted:bg-key-hover [&_svg]:pointer-events-none [&_svg]:shrink-0'

function DropdownMenuItem({
  className,
  variant = 'default',
  ...props
}: MenuPrimitive.Item.Props & { variant?: 'default' | 'destructive' }) {
  return (
    <MenuPrimitive.Item
      data-slot="dropdown-menu-item"
      data-variant={variant}
      className={cn(item, 'data-[variant=destructive]:text-alert-ink', className)}
      {...props}
    />
  )
}

function DropdownMenuCheckboxItem({ className, children, ...props }: MenuPrimitive.CheckboxItem.Props) {
  return (
    <MenuPrimitive.CheckboxItem data-slot="dropdown-menu-checkbox-item" className={cn(item, 'pl-[30px]', className)} {...props}>
      <span className={mark}>
        <MenuPrimitive.CheckboxItemIndicator>
          <Icon name="check" size={14} />
        </MenuPrimitive.CheckboxItemIndicator>
      </span>
      {children}
    </MenuPrimitive.CheckboxItem>
  )
}

function DropdownMenuRadioGroup(props: MenuPrimitive.RadioGroup.Props) {
  return <MenuPrimitive.RadioGroup data-slot="dropdown-menu-radio-group" {...props} />
}

function DropdownMenuRadioItem({ className, children, ...props }: MenuPrimitive.RadioItem.Props) {
  return (
    <MenuPrimitive.RadioItem data-slot="dropdown-menu-radio-item" className={cn(item, 'pl-[30px]', className)} {...props}>
      <span className={mark}>
        <MenuPrimitive.RadioItemIndicator>
          <span className="block size-lamp rounded-full bg-route" />
        </MenuPrimitive.RadioItemIndicator>
      </span>
      {children}
    </MenuPrimitive.RadioItem>
  )
}

function DropdownMenuSeparator({ className, ...props }: MenuPrimitive.Separator.Props) {
  return <MenuPrimitive.Separator data-slot="dropdown-menu-separator" className={cn('mx-1 my-1 border-t border-rule-2', className)} {...props} />
}

function DropdownMenuShortcut({ className, ...props }: React.ComponentProps<'span'>) {
  return <span data-slot="dropdown-menu-shortcut" className={cn('ml-auto pl-4 mono-meta text-muted-foreground', className)} {...props} />
}

function DropdownMenuSub(props: MenuPrimitive.SubmenuRoot.Props) {
  return <MenuPrimitive.SubmenuRoot data-slot="dropdown-menu-sub" {...props} />
}

function DropdownMenuSubTrigger({ className, children, ...props }: MenuPrimitive.SubmenuTrigger.Props) {
  return (
    <MenuPrimitive.SubmenuTrigger
      data-slot="dropdown-menu-sub-trigger"
      className={cn(item, 'data-popup-open:bg-key-hover', className)}
      {...props}
    >
      {children}
      <Icon name="chev-r" size={14} className="ml-auto text-muted-foreground" />
    </MenuPrimitive.SubmenuTrigger>
  )
}

function DropdownMenuSubContent(props: React.ComponentProps<typeof DropdownMenuContent>) {
  return <DropdownMenuContent side="right" align="start" alignOffset={-5} sideOffset={0} {...props} />
}

export {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
}

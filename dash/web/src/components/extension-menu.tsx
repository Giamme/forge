// The app's menu for an extension's frame (ui.menu, lib/extension-menu.ts): drawn by the app, at the point
// the frame names, over whatever is there, so a menu in a small panel is not cut at the panel's edge. A
// frame in a window of its own has its menu in that window. ExtensionMenu is mounted once; MenuItems
// draws the same entries under a key of the page header.
import { useMemo, type ReactNode } from 'react'
import { Icon } from '@/components/icons'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from '@/components/ui/dropdown-menu'
import { endMenu, useOpenMenu, type MenuEntry, type MenuItem, type OpenMenu } from '@/lib/extension-menu'
import { backInto } from '@/lib/frame-focus'
import { written } from '@/workbench/keys'

export function ExtensionMenu() {
  const menu = useOpenMenu()
  return menu ? <FrameMenu key={menu.id} menu={menu} /> : null
}

// giveBack returns the keyboard to the frame that asked for the menu. A press beside the menu closes it, and once that
// press is over the browser takes the keyboard to the page's body: the frame then gets it again. A press on something
// that takes the keyboard itself keeps it.
function giveBack(frame: HTMLIFrameElement) {
  const page = frame.ownerDocument
  backInto(frame)
  setTimeout(() => page.activeElement === page.body && backInto(frame))
}

function FrameMenu({ menu }: { menu: OpenMenu }) {
  // The point in the window: the frame's own pixels are the window's times the interface's size, which
  // the frame's box tells (its layout width against the width it is drawn with).
  const anchor = useMemo(
    () => ({
      getBoundingClientRect: () => {
        const box = menu.frame.getBoundingClientRect()
        const scale = menu.frame.clientWidth ? box.width / menu.frame.clientWidth : 1
        return new DOMRect(box.left + menu.x * scale, box.top + menu.y * scale, 0, 0)
      },
    }),
    [menu],
  )
  return (
    <DropdownMenu open onOpenChange={(open) => !open && endMenu(menu.id, null)}>
      <DropdownMenuContent
        data-extension-menu
        side="bottom"
        align="start"
        sideOffset={2}
        anchor={anchor}
        container={menu.frame.ownerDocument.body}
        className="min-w-44"
        finalFocus={() => {
          giveBack(menu.frame)
          return false
        }}
      >
        <MenuItems items={menu.items} pick={(id) => endMenu(menu.id, id)} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

// Signs says what stands in front of the titles of a list, so that they are in a line: nothing or an icon where nothing
// can be ticked, else the tick and the icon in one place, or each in its own once an entry has both.
type Signs = 'icons' | 'one' | 'two'

export function MenuItems({ items, pick }: { items: readonly MenuItem[]; pick(id: string): void }) {
  const ticked = items.filter((item) => item?.checked !== undefined)
  const signs = !ticked.length ? 'icons' : ticked.some((item) => item?.icon) ? 'two' : 'one'
  return items.map((item, index) => {
    if (!item) return <DropdownMenuSeparator key={index} />
    if (item.items) {
      return (
        <DropdownMenuSub key={index}>
          <DropdownMenuSubTrigger disabled={item.disabled}>
            <Face item={item} signs={signs} />
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="min-w-40">
            <MenuItems items={item.items} pick={pick} />
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      )
    }
    return (
      <DropdownMenuItem
        key={index}
        disabled={item.disabled}
        variant={item.danger ? 'destructive' : 'default'}
        {...(item.checked === undefined ? {} : { role: 'menuitemcheckbox', 'aria-checked': item.checked })}
        onClick={() => pick(item.id)}
      >
        <Face item={item} signs={signs} />
        {item.keys && <DropdownMenuShortcut>{written(item.keys)}</DropdownMenuShortcut>}
      </DropdownMenuItem>
    )
  })
}

function Face({ item, signs }: { item: MenuEntry; signs: Signs }) {
  const icon = item.icon && <Icon name={item.icon} size={14} className="text-ink-2" />
  const place = (sign: ReactNode) => (
    <span data-slot="menu-tick" className="inline-flex w-3.5 flex-none">
      {sign}
    </span>
  )
  const tick = item.checked && <Icon name="check" size={14} />
  return (
    <>
      {signs === 'icons' ? icon : place(tick || (signs === 'one' && icon))}
      {signs === 'two' && place(icon)}
      <span className="min-w-0 truncate">{item.title}</span>
    </>
  )
}

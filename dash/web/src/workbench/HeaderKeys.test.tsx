// The keys of an extension's page that the head of a narrow group has no room for: they stand in the panel's menu.
import { useRef } from 'react'
import type { IDockviewPanel } from 'dockview-react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DropdownMenu, DropdownMenuContent } from '@/components/ui/dropdown-menu'
import { clearFace, setFace } from '@/lib/panel-face'
import { HeaderKeys, KeysWithoutRoom } from './HeaderKeys'

const PANEL = 'ext.draw.canvas'
afterEach(() => {
  clearFace(PANEL)
  vi.restoreAllMocks()
})

// setup draws the head of a group, which shows its first keys, and the panel's menu. shows is how many have room, or null
// for a head that does not show at all.
async function setup(shows: number | null) {
  const face = {
    extension: 'Draw',
    commands: [],
    keys: [
      { id: 'undo', title: 'Undo', icon: 'undo' as const },
      { id: 'play', title: 'Play', icon: 'play' as const, on: true },
      { id: 'zoom', title: 'Zoom', label: '100%', menu: [{ id: 'fit', title: 'Fit it in' }] },
      { id: 'run', title: 'Start a run', disabled: true },
    ],
    press: vi.fn(),
    run: vi.fn(),
    focus: vi.fn(),
  }
  setFace(PANEL, face)
  vi.spyOn(Element.prototype, 'getClientRects').mockImplementation(function (this: Element) {
    const at = [...(this.closest('[data-slot=header-keys]')?.children ?? [])].indexOf(this)
    return (shows === null || at >= shows ? [] : [new DOMRect()]) as unknown as DOMRectList
  })
  const picked = vi.fn()
  function Group() {
    const group = useRef<HTMLDivElement>(null)
    const panel = {
      id: PANEL,
      group: {
        get element() {
          return group.current
        },
      },
    } as unknown as IDockviewPanel
    return (
      <>
        <div ref={group}>
          <HeaderKeys panel={PANEL} quiet />
        </div>
        <DropdownMenu defaultOpen>
          <DropdownMenuContent>
            <KeysWithoutRoom panel={panel} picked={picked} />
          </DropdownMenuContent>
        </DropdownMenu>
      </>
    )
  }
  render(<Group />)
  const menu = await screen.findByRole('menu')
  return { face, picked, entries: () => [...menu.querySelectorAll('[role^=menuitem]')].map((one) => one.textContent) }
}

describe('the keys that a head has no room for', () => {
  it('stand in the menu of the panel, and do there what they do in the head', async () => {
    const { face, picked, entries } = await setup(1)
    expect(entries()).toEqual(['Play', 'Zoom', 'Start a run'])
    expect(screen.getByRole('menuitemcheckbox', { name: 'Play' })).toBeChecked()
    expect(screen.getByRole('menuitem', { name: 'Start a run' })).toHaveAttribute('aria-disabled', 'true')
    act(() => screen.getByRole('menuitem', { name: 'Zoom' }).focus())
    await userEvent.setup().keyboard('{ArrowRight}')
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Fit it in' }))
    expect(face.press).toHaveBeenCalledWith('zoom', 'fit', undefined)
    expect(picked).toHaveBeenCalledWith(face)
  })

  it('press as themselves when they have no menu of their own', async () => {
    const { face } = await setup(1)
    await userEvent.setup().click(screen.getByRole('menuitemcheckbox', { name: 'Play' }))
    expect(face.press).toHaveBeenCalledWith('play')
  })

  it('are none while there is room, or where the page header has them', async () => {
    expect((await setup(4)).entries()).toEqual([])
  })

  it('are none in a head that does not show', async () => {
    expect((await setup(null)).entries()).toEqual([])
  })
})

// The keys are somewhere, whatever goes away with them: a menu's opener, the row of a terminal that ended.
import { act, render, screen } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { keysHome, useKeysHome } from './keys-home'

const settled = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 5)))

let leave: (() => void) | undefined
afterEach(() => leave?.())
function home() {
  const give = vi.fn()
  leave = keysHome(give)
  return give
}

function Row({ name }: { name: string }) {
  const ref = useRef<HTMLButtonElement>(null)
  useKeysHome(ref)
  return <button ref={ref}>{name}</button>
}

describe('an element that goes while it has the keys', () => {
  it('sends them home', async () => {
    const give = home()
    const { rerender } = render(<Row key="a" name="one" />)
    screen.getByRole('button', { name: 'one' }).focus()
    rerender(<></>)
    await settled()
    expect(give).toHaveBeenCalledOnce()
  })

  it('and one that had none sends nothing', async () => {
    const give = home()
    const rows = (one: boolean) => (
      <>
        {one && <Row key="a" name="one" />}
        <Row key="b" name="two" />
      </>
    )
    const { rerender } = render(rows(true))
    screen.getByRole('button', { name: 'two' }).focus()
    rerender(rows(false))
    await settled()
    expect(give).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'two' })).toHaveFocus()
  })

  it('leaves them to what has taken them since', async () => {
    const give = home()
    const { rerender } = render(<Row key="a" name="one" />)
    screen.getByRole('button', { name: 'one' }).focus()
    rerender(<Row key="b" name="two" />)
    screen.getByRole('button', { name: 'two' }).focus()
    await settled()
    expect(give).not.toHaveBeenCalled()
  })
})

describe('a menu', () => {
  const menu = (open: boolean, opener: boolean) => (
    <DropdownMenu open={open}>
      {opener && <DropdownMenuTrigger>More</DropdownMenuTrigger>}
      <DropdownMenuContent>
        <DropdownMenuItem>End it</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )

  it('sends them home when what opened it is gone', async () => {
    const give = home()
    const { rerender } = render(menu(false, true))
    screen.getByRole('button', { name: 'More' }).focus()
    rerender(menu(true, true))
    await screen.findByRole('menu')
    await settled()
    rerender(menu(false, false))
    await settled()
    expect(give).toHaveBeenCalledOnce()
  })

  it('gives them back to what opened it when that is there', async () => {
    const give = home()
    const { rerender } = render(menu(false, true))
    const opener = screen.getByRole('button', { name: 'More' })
    opener.focus()
    rerender(menu(true, true))
    await screen.findByRole('menu')
    await settled()
    rerender(menu(false, true))
    await settled()
    expect(opener).toHaveFocus()
    expect(give).not.toHaveBeenCalled()
  })
})

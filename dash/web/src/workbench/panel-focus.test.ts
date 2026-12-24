// How a panel that takes the keys its own way (a terminal) gets them: at once, a frame later when it is only being
// drawn, or once it says how; and never from under the hands of who writes elsewhere.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { focusEmptyView, focusPanel, onPanelFocus, takesFocus } from './panel-focus'

let frames: (() => void)[] = []
const frame = () => frames.splice(0).forEach((run) => run())
const soon = () => new Promise<void>((resolve) => queueMicrotask(resolve))

beforeEach(() => {
  frames = []
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => frames.push(run))
})
const leave: (() => void)[] = []
afterEach(() => {
  leave.splice(0).forEach((undo) => undo())
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

function field() {
  const input = document.body.appendChild(document.createElement('textarea'))
  input.focus()
  return input
}

describe('focusPanel', () => {
  it('has a panel take the keys, in one of the next frames when it cannot yet', () => {
    const focus = vi.fn<() => boolean>().mockReturnValueOnce(false).mockReturnValueOnce(false).mockReturnValue(true)
    leave.push(onPanelFocus('p1', focus))
    expect(takesFocus('p1')).toBe(true)
    expect(focusPanel('p1')).toBe(true)
    frame()
    frame()
    frame()
    expect(focus).toHaveBeenCalledTimes(3)
  })

  it('gives up on one that never can, and on one that another was asked for after', () => {
    const never = vi.fn(() => false)
    leave.push(onPanelFocus('p1', never))
    focusPanel('p1')
    for (let i = 0; i < 30; i++) frame()
    expect(never).toHaveBeenCalledTimes(11)
    never.mockClear()
    const other = vi.fn(() => true)
    leave.push(onPanelFocus('p2', other))
    focusPanel('p1')
    focusPanel('p2')
    frame()
    expect(never).toHaveBeenCalledOnce()
    expect(other).toHaveBeenCalledOnce()
  })

  it('takes nothing from who writes somewhere else by then', () => {
    const focus = vi.fn(() => false)
    leave.push(onPanelFocus('p1', focus))
    focusPanel('p1')
    field()
    frame()
    expect(focus).toHaveBeenCalledOnce()
  })

  it('gives the keys to a panel that says how only later, unless one writes elsewhere since', async () => {
    const focus = vi.fn()
    expect(focusPanel('late')).toBe(false)
    leave.push(onPanelFocus('late', focus))
    await soon()
    expect(focus).toHaveBeenCalledOnce()
    // Asked for from a field, as a filter's Enter does: the field gives them up.
    focus.mockClear()
    field()
    focusPanel('later')
    leave.push(onPanelFocus('later', focus))
    await soon()
    expect(focus).toHaveBeenCalledOnce()
    focus.mockClear()
    focusPanel('latest')
    field()
    leave.push(onPanelFocus('latest', focus))
    await soon()
    expect(focus).not.toHaveBeenCalled()
  })

  // A question of the page before, or a menu, may be open by the time that an extension's page is there.
  it('takes nothing from a dialog or a menu that is open by then, and all from one that closes', async () => {
    const focus = vi.fn()
    const popup = document.body.appendChild(document.createElement('div'))
    popup.dataset.baseUiPortal = ''
    popup.innerHTML = '<div role="alertdialog" data-open=""><button>Send</button></div>'
    focusPanel('p1')
    popup.querySelector('button')!.focus()
    leave.push(onPanelFocus('p1', focus))
    await soon()
    expect(focus).not.toHaveBeenCalled()
    focusPanel('p2')
    popup.innerHTML = '<div role="menu" data-ending-style=""><button role="menuitem">End it</button></div>'
    popup.querySelector('button')!.focus()
    leave.push(onPanelFocus('p2', focus))
    await soon()
    expect(focus).toHaveBeenCalledOnce()
  })
})

describe('focusEmptyView', () => {
  it('gives the keys to the main key of a view with no tile', () => {
    document.body.innerHTML = '<div data-slot="tiles-empty"><button>Open claude</button><button data-main="true">New terminal</button></div>'
    focusEmptyView()
    expect(document.activeElement).toHaveTextContent('New terminal')
  })

  it('gives them to the first workspace on the page of all of them', () => {
    document.body.innerHTML = '<div data-slot="workspaces-home"><button>More for Desk</button><a data-opens href="#/workspaces/u-desk">Desk</a><a data-opens href="#/workspaces/u-lab">Lab</a></div>'
    focusEmptyView()
    expect(document.activeElement).toHaveTextContent('Desk')
  })
})

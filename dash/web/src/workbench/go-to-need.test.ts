// A task that waits for the person, gone to from the bell: Home shows, the task is picked, and the keys go to where it
// is answered once that is drawn, unless the person did something else meanwhile.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { goToNeed } from './go-to-need'

const store = { go: vi.fn(), openRun: vi.fn(), selection: { pickTask: vi.fn(), pickRun: vi.fn() } }
const go = (run: string, task?: string) => goToNeed(store as never, run, task)

const draw = (need: string, inside: string) => {
  const item = document.createElement('div')
  item.dataset.needs = need
  item.innerHTML = inside
  item.scrollIntoView = vi.fn()
  document.body.append(item)
  return item
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  vi.runAllTimers()
  vi.useRealTimers()
  vi.clearAllMocks()
  document.body.replaceChildren()
})

describe('going to what waits', () => {
  it('goes to Home and picks the task, whose answer has the keys once it is there', () => {
    go('k2', 'tests')
    expect(store.go).toHaveBeenCalledWith('#/home')
    expect(store.selection.pickTask).toHaveBeenCalledWith('tests', 'k2')
    vi.advanceTimersByTime(300)
    draw('k1:tests', '<input>') // another run's task of the same name
    vi.advanceTimersByTime(300)
    expect(document.body).toHaveFocus()
    const item = draw('k2:tests', '<a href="#">tests</a><input>')
    vi.advanceTimersByTime(100)
    expect(item.querySelector('input')).toHaveFocus()
    expect(item.scrollIntoView).toHaveBeenCalled()
  })

  it('goes to a run that stopped, on the key that goes on with it, once that is read', () => {
    const item = draw('', '<a href="#">the run</a><button>Not now</button>')
    delete item.dataset.needs
    item.dataset.stopped = 'k2'
    item.setAttribute('aria-busy', 'true')
    go('k2')
    expect(store.selection.pickRun).toHaveBeenCalledWith('k2')
    vi.advanceTimersByTime(300)
    expect(document.body).toHaveFocus() // not on the key that takes it off the list
    item.removeAttribute('aria-busy')
    item.querySelector('button')!.insertAdjacentHTML('beforebegin', '<div data-slot="act-keys"><button disabled>Held</button><button>Start again</button></div>')
    vi.advanceTimersByTime(100)
    expect(item.querySelector('[data-slot=act-keys] button:enabled')).toHaveFocus()
    // One with nothing to press leads to its page.
    item.querySelector('[data-slot=act-keys]')!.remove()
    go('k2')
    vi.advanceTimersByTime(100)
    expect(item.querySelector('a')).toHaveFocus()
    expect(store.openRun).not.toHaveBeenCalled()
    // An older one, which Home does not list, is shown itself.
    go('k9')
    vi.advanceTimersByTime(100)
    expect(store.openRun).toHaveBeenCalledWith('k9')
  })

  it('takes the first choice of a decision, and no keys for a run alone', () => {
    const item = draw('k2:tests', '<button>Extension’s</button><div role="group"><button>Retry</button><button>Accept</button></div>')
    go('k2', 'tests')
    vi.advanceTimersByTime(100)
    expect(item.querySelector('[role=group] button')).toHaveFocus()
    ;(document.activeElement as HTMLElement).blur()
    go('k2')
    expect(store.selection.pickRun).toHaveBeenCalledWith('k2')
    vi.advanceTimersByTime(100)
    expect(document.body).toHaveFocus()
  })

  it('leaves the keys to a person who did something else meanwhile, and gives up after a while', () => {
    go('k2', 'tests')
    vi.advanceTimersByTime(100)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'x' }))
    const item = draw('k2:tests', '<input>')
    vi.advanceTimersByTime(1000)
    expect(item.querySelector('input')).not.toHaveFocus()

    item.remove()
    go('k2', 'tests')
    vi.advanceTimersByTime(5000)
    draw('k2:tests', '<input>')
    vi.advanceTimersByTime(1000)
    expect(document.body).toHaveFocus()
  })

  it('goes to the last one asked for', () => {
    const first = draw('k2:tests', '')
    const second = draw('k2:docs', '')
    go('k2', 'tests')
    vi.advanceTimersByTime(100)
    go('k2', 'docs')
    first.innerHTML = second.innerHTML = '<input>'
    vi.advanceTimersByTime(100)
    expect(second.querySelector('input')).toHaveFocus()
  })
})

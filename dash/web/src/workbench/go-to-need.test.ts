// What waits for the person, gone to from the bell or with its key: it is dealt with on the page that shows, if that has it,
// else on Home, and a plan on its own page. The keys go to its answer, or to the key that goes on with it, once that is
// drawn, unless the person did something else meanwhile.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { goToNeed, goToPlan, needAt } from './go-to-need'

const store = { openOnHome: vi.fn(), openRun: vi.fn(), openPlan: vi.fn(), selection: { pickTask: vi.fn(), pickRun: vi.fn() } }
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
    expect(store.openOnHome).toHaveBeenCalledWith('needs')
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

  it('stays on the page that has the question', () => {
    const { dataset } = document.documentElement
    const item = draw('k2:tests', '<input>')
    expect(needAt('k2', 'tests')).toBe(item)
    expect(needAt('k2')).toBeNull()
    go('k2', 'tests')
    vi.advanceTimersByTime(100)
    expect(item.querySelector('input')).toHaveFocus()
    expect(store.openOnHome).not.toHaveBeenCalled()
    expect(store.selection.pickTask).toHaveBeenCalledWith('tests', 'k2')
    expect(dataset.keyboard).toBeUndefined()
    // By the key the panel in front has a border until the keys are somewhere else.
    dataset.keyboard = 'on'
    go('k2', 'tests')
    vi.advanceTimersByTime(100)
    expect(dataset.keyboard).toBe('tab')
    delete dataset.keyboard
  })

  it('goes to a run that stopped, on the key that goes on with it, once that is read', () => {
    go('k2')
    expect(store.openOnHome).toHaveBeenCalledWith('needs')
    expect(store.selection.pickRun).toHaveBeenCalledWith('k2')
    const item = draw('k2', '<a href="#">the run</a><button>Not now</button>')
    item.setAttribute('aria-busy', 'true')
    vi.advanceTimersByTime(300)
    expect(document.body).toHaveFocus() // not on the key that takes it off the list
    item.removeAttribute('aria-busy')
    item.querySelector('button')!.insertAdjacentHTML('beforebegin', '<button data-goes-on disabled>Held</button><button data-goes-on>Start again</button>')
    vi.advanceTimersByTime(100)
    expect(item.querySelector('[data-goes-on]:enabled')).toHaveFocus()
    // One with nothing to press leads to its page.
    item.querySelectorAll('[data-goes-on]').forEach((key) => key.remove())
    go('k2')
    vi.advanceTimersByTime(100)
    expect(item.querySelector('a')).toHaveFocus()
    expect(store.openRun).not.toHaveBeenCalled()
  })

  it('shows an older run itself, which Home does not list', () => {
    const home = document.createElement('div')
    home.dataset.slot = 'needs-you'
    go('k9')
    vi.advanceTimersByTime(100)
    expect(store.openRun).not.toHaveBeenCalled() // Home is still on its way
    document.body.append(home)
    home.append(draw('k2', '<button data-goes-on>Start again</button>'))
    vi.advanceTimersByTime(100)
    expect(store.openRun).toHaveBeenCalledWith('k9')
    expect(document.body).toHaveFocus()
    const item = draw('k9', '<button data-goes-on>Start again</button>')
    vi.advanceTimersByTime(100)
    expect(item.querySelector('button')).toHaveFocus()
    expect(store.openRun).toHaveBeenCalledTimes(1)
  })

  it('goes to a plan on its page, on the key that approves it', () => {
    goToPlan(store as never, 'k4')
    expect(store.openPlan).toHaveBeenCalledWith('k4')
    const item = draw('k4', '<a href="#">what it says</a><button>Discard</button>')
    vi.advanceTimersByTime(100)
    expect(document.body).toHaveFocus()
    item.insertAdjacentHTML('beforeend', '<button data-goes-on>Approve and run</button>')
    vi.advanceTimersByTime(100)
    expect(item.querySelector('[data-goes-on]')).toHaveFocus()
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

// What is read only once somebody can see it.
import { act, render, screen } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useCameOnScreen } from './onscreen'

const watching = new Set<(entries: { isIntersecting: boolean }[]) => void>()

afterEach(() => {
  watching.clear()
  vi.unstubAllGlobals()
})

// shows says whether the panel can be seen, as the browser does: behind another tab it cannot.
const shows = (isIntersecting: boolean) => act(() => [...watching].forEach((tell) => tell([{ isIntersecting }])))

function Panel() {
  const around = useRef<HTMLDivElement>(null)
  return <div ref={around}>{useCameOnScreen(around) ? 'read' : 'not yet'}</div>
}

describe('useCameOnScreen', () => {
  it('waits until the panel is on screen once, and is done then', () => {
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(readonly tell: (entries: { isIntersecting: boolean }[]) => void) {}
        observe = () => watching.add(this.tell)
        disconnect = () => watching.delete(this.tell)
      },
    )
    render(<Panel />)
    shows(false)
    expect(screen.getByText('not yet')).toBeInTheDocument()
    shows(true)
    expect(screen.getByText('read')).toBeInTheDocument()
    expect(watching.size).toBe(0)
  })

  it('does not wait where the browser cannot tell', () => {
    vi.stubGlobal('IntersectionObserver', undefined)
    render(<Panel />)
    expect(screen.getByText('read')).toBeInTheDocument()
  })
})

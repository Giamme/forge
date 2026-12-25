import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { watchTitles } from '@/lib/tips'
import { TitleTip } from './title-tip'
import { Tip } from './tooltip-button'
import { Button } from './ui/button'

let stop: () => void
beforeEach(() => {
  vi.useFakeTimers()
  stop = watchTitles(window)
})
afterEach(() => {
  act(stop)
  vi.useRealTimers()
})

const said = () => [...document.querySelectorAll('[data-slot=tooltip-content][data-open]')].map((tip) => [...tip.children].map((part) => part.textContent))
const rest = (el: Element) => {
  act(() => {
    fireEvent.pointerOver(el)
    vi.advanceTimersByTime(400)
  })
  return said()
}

// A browser's own tip is in letters and colours that are nobody's here.
it('a title shows as a tip of the app’s, one at a time', () => {
  render(
    <>
      <a href="#/runs/1" title="Index attachments: PDF and DOCX">
        <i>Index attach…</i>
      </a>
      <span title={'Tests\npython -m pytest'}>Tests</span>
      <span title="Tests">Tests</span>
      <TitleTip />
    </>,
  )
  const [lines, read] = screen.getAllByText('Tests')
  expect(rest(screen.getByText('Index attach…'))).toEqual([['Index attachments: PDF and DOCX']])
  expect(screen.getByRole('link').title).toBe('') // the browser finds nothing to show
  expect(rest(lines)).toEqual([['python -m pytest']]) // and nothing that can be read there
  expect(rest(read)).toEqual([])
  expect(screen.getByRole('link').title).toBe('Index attachments: PDF and DOCX')
})

it('a key that is off has its tip too, with what it is short for; one that is on shows its own', () => {
  const keys = (off: boolean) => (
    <div title="All of them">
      <Tip label={off ? 'Read-only: no run starts' : 'Start a run'} shortcut="Ctrl Enter">
        <Button disabled={off}>Run</Button>
      </Tip>
      <TitleTip />
    </div>
  )
  const { rerender } = render(keys(true))
  expect(rest(screen.getByRole('button'))).toEqual([['Read-only: no run starts', 'Ctrl Enter']])
  rerender(keys(false))
  act(() => void fireEvent.pointerOver(document.body))
  expect(rest(screen.getByRole('button'))).toEqual([]) // nor does what is around it say anything
})

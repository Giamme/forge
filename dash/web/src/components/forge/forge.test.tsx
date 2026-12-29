// Forge's own parts (D1): each says its state in text, as well as in colour.
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Kbd } from '@/components/ui/kbd'
import { Lamp } from './lamp'
import { Brand, Mark } from './mark'
import { ModelPlate, Plate } from './plate'
import { Clock, Stat, Stats } from './readout'
import { Severity, SeverityCounts } from './severity'
import { LAMP_STATES, LAMP_WORDS, stripLabel } from './states'
import { Strip } from './strip'

describe('Lamp', () => {
  it('says its state as text', () => {
    render(
      <>
        {LAMP_STATES.map((state) => (
          <Lamp key={state} state={state} />
        ))}
      </>,
    )
    for (const state of LAMP_STATES) {
      const lamp = screen.getByRole('img', { name: LAMP_WORDS[state] })
      expect(lamp).toHaveAttribute('data-state', state)
    }
  })

  it('takes a label in place of the state word', () => {
    render(<Lamp state="hollow-red" label="waiting for your answer" />)
    expect(screen.getByRole('img', { name: 'waiting for your answer' })).toHaveAttribute('data-state', 'hollow-red')
  })

  it('stays out of the way when the text beside it says the state', () => {
    const { container } = render(<Lamp state="green" decorative />)
    const lamp = container.querySelector('[data-slot=lamp]')!
    expect(lamp).toHaveAttribute('aria-hidden', 'true')
    expect(lamp).not.toHaveAttribute('role')
    expect(screen.queryByRole('img')).toBeNull()
  })

  it('breathes when amber, unless told not to', () => {
    const { container } = render(
      <>
        <Lamp state="amber" />
        <Lamp state="amber" pulse={false} />
        <Lamp state="green" />
      </>,
    )
    const lamps = container.querySelectorAll('[data-slot=lamp]')
    expect(lamps[0]).toHaveClass('lamp-live')
    expect(lamps[1]).not.toHaveClass('lamp-live')
    expect(lamps[2]).not.toHaveClass('lamp-live')
  })

  it('opens a ring once when the thing it stands for ends or asks while one looks on', () => {
    const ring = () => document.querySelector('[data-slot=lamp-news]')
    const { rerender } = render(<Lamp of="cart" state="off" />)
    rerender(<Lamp of="cart" state="amber" />)
    expect(ring()).toBeNull() // what begins has its halo
    rerender(<Lamp of="cart" state="green" />)
    expect(ring()).toBeInTheDocument()
    // The place on the page comes to show another task: how that one ended is no news.
    rerender(<Lamp of="tests" state="red" />)
    expect(ring()).toBeNull()
    rerender(<Lamp of="tests" state="hollow-red" />)
    expect(ring()).toBeInTheDocument()
  })
})

describe('Strip', () => {
  it('draws a block per task and says the counts in words', () => {
    const { container } = render(<Strip tasks={['green', 'green', 'amber', 'hollow-red', 'off']} />)
    expect(container.querySelectorAll('i[data-state]')).toHaveLength(5)
    expect(screen.getByRole('img', { name: '2 merged, 1 running, 1 waiting for input, 1 pending' })).toBeInTheDocument()
    expect(container).toHaveTextContent('2/5')
  })

  it('counts a task that a person accepted, or that had nothing to change, among those done', () => {
    const { container } = render(<Strip tasks={['green', 'hollow-green', 'off']} />)
    expect(container).toHaveTextContent('2/3')
  })

  it('says a plan that has not started, and an empty one', () => {
    expect(stripLabel(['off', 'off', 'off'])).toBe('3 planned')
    expect(stripLabel([])).toBe('no tasks')
    expect(stripLabel(['red', 'hollow-amber', 'hollow-green'])).toBe('1 failed, 1 interrupted, 1 accepted')
  })

  it('stays as wide with a long count: the blocks give it their place', () => {
    const width = (done: number, all: number) => {
      const { container } = render(<Strip tasks={Array.from({ length: all }, (_, i) => (i < done ? 'green' : 'amber'))} room={92} />)
      const blocks = [...container.querySelectorAll<HTMLElement>('i[data-state]')].map((block) => Number.parseFloat(block.style.width))
      return blocks.reduce((sum, one) => sum + one, 0) + 2 * (blocks.length - 1) + 7.5 * `${done}/${all}`.length
    }
    expect(width(7, 7)).toBeLessThanOrEqual(92 + 7.5 * 3)
    for (const [done, all] of [[10, 12], [80, 100], [280, 300], [1200, 1300]]) expect(width(done, all), `${done}/${all}`).toBeLessThanOrEqual(92 + 7.5 * 3 + 1)
  })

  it('has no count of a single task, nor where it is left out', () => {
    for (const strip of [<Strip key="one" tasks={['off']} />, <Strip key="none" tasks={[]} />, <Strip key="out" tasks={['green', 'off']} count={false} />]) {
      const { container, unmount } = render(strip)
      expect(container).not.toHaveTextContent(/\d/)
      unmount()
    }
  })
})

describe('Mark and Brand', () => {
  it('is lit while runs are at work, and says nothing by itself', () => {
    const { container, rerender } = render(<Mark lit />)
    const mark = container.querySelector('[data-slot=mark]')!
    expect(mark).toHaveAttribute('data-lit')
    expect(mark).toHaveAttribute('aria-hidden', 'true')
    rerender(<Mark />)
    expect(mark).not.toHaveAttribute('data-lit')
  })

  it("has the app's name beside it on a page without the bar", () => {
    render(<Brand />)
    expect(screen.getByText('Forge')).toBeInTheDocument()
  })
})

describe('Clock and Stats', () => {
  it('shows how long something has been at work', () => {
    render(<Clock>1h31m</Clock>)
    expect(screen.getByText('1h31m')).toHaveClass('mono-readout')
  })

  it('gives each number its label', () => {
    render(
      <Stats>
        <Stat label="tasks" value={8} />
        <Stat label="findings" value={0} title="Of the last review" />
      </Stats>,
    )
    expect(screen.getAllByRole('term').map((term) => term.textContent)).toEqual(['tasks', 'findings'])
    expect(screen.getAllByRole('definition').map((value) => value.textContent)).toEqual(['8', '0'])
  })
})

describe('Plate and ModelPlate', () => {
  it('is a plate, in the label face or the brand face', () => {
    render(
      <>
        <Plate>Needs you</Plate>
        <Plate size="brand">Forge</Plate>
      </>,
    )
    expect(screen.getByText('Needs you')).toHaveClass('label-plate', 'bg-plate', 'text-plate-ink')
    expect(screen.getByText('Forge')).toHaveClass('label-brand')
  })

  it('reads a model and its effort as it shows them', () => {
    const { container } = render(<ModelPlate model="opus" effort="high" />)
    expect(container.firstChild).toHaveTextContent('opus high')
  })

  it('needs no effort', () => {
    const { container } = render(<ModelPlate model="sonnet" />)
    expect(container.firstChild).toHaveTextContent(/^sonnet$/)
  })
})

describe('Severity', () => {
  it('says severity and P0 to P3, each in its colour', () => {
    const { container } = render(
      <>
        {([0, 1, 2, 3] as const).map((p) => (
          <Severity key={p} p={p} />
        ))}
      </>,
    )
    const chips = container.querySelectorAll('[data-slot=severity]')
    expect([...chips].map((chip) => chip.textContent)).toEqual(['severity P0', 'severity P1', 'severity P2', 'severity P3'])
    expect(chips[0]).toHaveClass('text-sev-p0')
    expect(chips[3]).toHaveClass('text-sev-p3')
  })

  it('has a sign for a finding whose reviewer gave no severity', () => {
    render(<Severity p={null} />)
    expect(screen.getByTitle('Its reviewer gave no severity')).toHaveTextContent('no severity givenP?')
  })

  it('counts them side by side, with a number where there is more than one', () => {
    const { container } = render(<SeverityCounts counts={[[0, 1], [2, 14], [null, 2]]} />)
    expect(container).toHaveTextContent(/^severity P0severity P214no severity givenP\?2$/)
  })
})

describe('Kbd', () => {
  it('is a key', () => {
    render(<Kbd>Ctrl K</Kbd>)
    expect(screen.getByText('Ctrl K').tagName).toBe('KBD')
  })
})

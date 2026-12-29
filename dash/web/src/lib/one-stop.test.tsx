import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import { arrowsGo, oneStop } from './one-stop'

const ROWS = '[data-row]'
const asOneStop = oneStop(ROWS)

function List({ names, current }: { names: string[]; current?: string }) {
  return (
    <>
      <button type="button">Before</button>
      <ul ref={asOneStop} onKeyDown={(event) => arrowsGo(event, ROWS)}>
        {names.map((name) => (
          <li key={name}>
            <a data-row href={`#/${name}`} aria-current={name === current ? 'page' : undefined}>
              {name}
            </a>
          </li>
        ))}
      </ul>
      <button type="button">After</button>
    </>
  )
}

const focused = () => document.activeElement?.textContent
const stops = () => screen.getAllByRole('link').filter((row) => row.tabIndex === 0).map((row) => row.textContent)

describe('a list that is one stop', () => {
  it('is passed with one press of Tab, and gone through with the arrows, Home and End', async () => {
    render(<List names={['one', 'two', 'three']} />)
    screen.getByText('Before').focus()
    await userEvent.tab()
    expect(focused()).toBe('one')
    await userEvent.keyboard('{ArrowDown}')
    expect(focused()).toBe('two')
    await userEvent.keyboard('{End}')
    expect(focused()).toBe('three')
    await userEvent.keyboard('{ArrowDown}')
    expect(focused()).toBe('three')
    await userEvent.keyboard('{Home}')
    expect(focused()).toBe('one')
    await userEvent.keyboard('{ArrowUp}')
    expect(focused()).toBe('one')
    await userEvent.tab()
    expect(focused()).toBe('After')
  })

  it('is entered again where one left it', async () => {
    render(<List names={['one', 'two', 'three']} current="one" />)
    screen.getByText('Before').focus()
    await userEvent.tab()
    await userEvent.keyboard('{ArrowDown}')
    await userEvent.tab()
    await userEvent.tab({ shift: true })
    expect(focused()).toBe('two')
  })

  it('is entered at the page that shows, also after another page was gone to', async () => {
    const m = render(<List names={['one', 'two', 'three']} current="two" />)
    expect(stops()).toEqual(['two'])
    screen.getByText('one').focus()
    screen.getByText('After').focus()
    expect(stops()).toEqual(['one'])
    m.rerender(<List names={['one', 'two', 'three']} current="three" />)
    await waitFor(() => expect(stops()).toEqual(['three']))
  })

  it('always has a stop, whatever goes and comes', async () => {
    const m = render(<List names={['one', 'two']} />)
    screen.getByText('two').focus()
    screen.getByText('After').focus()
    m.rerender(<List names={['one', 'three', 'four']} />)
    await waitFor(() => expect(stops()).toEqual(['one']))
    m.rerender(<List names={['five', 'three', 'four']} />)
    await waitFor(() => expect(stops()).toEqual(['five']))
  })

  it('leaves the keys of the app alone', async () => {
    render(<List names={['one', 'two']} />)
    screen.getByText('one').focus()
    await userEvent.keyboard('{Alt>}{Shift>}{ArrowDown}{/Shift}{/Alt}')
    expect(focused()).toBe('one')
  })
})

const HEADS = 'th'
const asHeads = oneStop(HEADS)

// Heads stand beside each other, and each holds its order, and the edge that has the arrows for itself.
function Heads() {
  const [width, setWidth] = useState(100)
  return (
    <table>
      <thead ref={asHeads} onKeyDown={(event) => arrowsGo(event, HEADS, { across: true, round: true })}>
        <tr>
          {['State', 'Took', 'Changed'].map((name) => (
            <th key={name}>
              <button type="button">{name}</button>
              <div
                role="separator"
                aria-label={`Width of ${name}`}
                aria-valuenow={width}
                tabIndex={0}
                onKeyDown={(event) => {
                  if (event.key !== 'ArrowRight') return
                  event.preventDefault()
                  setWidth(width + 16)
                }}
              />
            </th>
          ))}
        </tr>
      </thead>
    </table>
  )
}

const RUNS = 'tr'
const asRuns = oneStop(RUNS)

function Runs({ picked }: { picked?: string }) {
  return (
    <table>
      <tbody ref={asRuns}>
        {['one', 'two', 'three'].map((name) => (
          <tr key={name} aria-selected={name === picked}>
            <td>
              <button type="button" data-by-arrows tabIndex={-1}>
                Its parts
              </button>
              <input type="checkbox" aria-label={`Tick ${name}`} />
              <a href={`#/${name}`}>{name}</a>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

describe('rows of which one is picked', () => {
  it('have what that one holds as stops, but for a key that the arrows stand for', async () => {
    const m = render(<Runs picked="two" />)
    await userEvent.tab()
    expect(screen.getByRole('checkbox', { name: 'Tick two' })).toHaveFocus()
    await userEvent.tab()
    expect(focused()).toBe('two')
    await userEvent.tab()
    expect(document.activeElement).toBe(document.body)
    m.rerender(<Runs picked="three" />)
    await waitFor(() => expect(stops()).toEqual(['three']))
  })
})

describe('rows that hold a few keys each', () => {
  it('have those of one row as stops, and the arrows go from row to row', async () => {
    render(<Heads />)
    await userEvent.tab()
    expect(focused()).toBe('State')
    await userEvent.keyboard('{ArrowRight}')
    expect(focused()).toBe('Took')
    await userEvent.tab()
    expect(document.activeElement).toBe(screen.getByRole('separator', { name: 'Width of Took' }))
    await userEvent.keyboard('{ArrowRight}')
    expect(document.activeElement).toHaveAttribute('aria-valuenow', '116')
    await userEvent.tab()
    expect(document.activeElement).toBe(document.body)
  })

  it('go round where the list says so', async () => {
    render(<Heads />)
    await userEvent.tab()
    await userEvent.keyboard('{ArrowLeft}')
    expect(focused()).toBe('Changed')
    await userEvent.keyboard('{ArrowRight}')
    expect(focused()).toBe('State')
  })
})

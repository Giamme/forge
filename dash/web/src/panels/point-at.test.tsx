// "@" in a composer (use-point-at.tsx): what it finds, and what stands in the message afterwards.
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { changeDesk, clearDesk, useDesk } from '@/lib/chat-desk'
import { folderURL } from '@/lib/folders'
import { placesURL, type Place } from '@/lib/places'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import { ChatComposer } from './chat-composer'
import { MentionText } from './mention-text'

afterEach(() => {
  cleanup()
  clearDesk('here')
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  FakeWebSocket.all = []
})

const folder = (path: string): Place => ({ path, folder: true })
const file = (path: string): Place => ({ path, folder: false })
const project = (name: string) => ({ id: name, name, root: `/src/${name}`, exists: true, runs: 0, last_run: null })
const SHOP: Record<string, Place[]> = {
  '': [folder('src'), file('README.md')],
  c: [file('src/cart.js'), folder('src/pages/checkout')],
  ca: [file('src/cart.js')],
  'src/': [folder('src/pages'), file('src/cart.js')],
  'src/cart.js': [file('src/cart.js'), file('src/cart.js.map')],
}

const sent = vi.fn()

function Compose({ also }: { also?: string[] }) {
  const { text } = useDesk('here')
  return <ChatComposer place="here" project="/src/shop" also={also} label="Your message" placeholder="" value={text} onChange={(text) => changeDesk('here', { text })} onSend={() => sent(text)} />
}

async function draw(also?: string[]) {
  sent.mockClear()
  const found = (root: string, lists: Record<string, Place[]>) => Object.entries(lists).map(([find, places]) => [placesURL(root, find), { top: root, places, more: false }])
  await renderPanel(<Compose also={also} />, {
    routes: {
      '/api/projects': { projects: [project('shop'), project('api')] },
      ...Object.fromEntries([...found('/src/shop', SHOP), ...found('/src/api', { '': [folder('db')], c: [], 'db/': [file('db/orders.sql')] })]),
      [folderURL('/home/me/', false)]: { path: '/home/me', parent: '/home', home: '/home/me', repo: false, top: '', more: false, roots: ['/'], folders: ['notes', 'my talks'].map((name) => ({ name, path: `/home/me/${name}`, repo: false })) },
    },
  })
  await waitFor(() => expect(screen.getByRole('button', { name: 'Point at a file, a folder or a project' })).toBeEnabled())
}

const box = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Your message' })
const offered = () => screen.queryAllByRole('option').map((one) => one.textContent)

describe('"@" in a composer', () => {
  it('finds a file by its letters, and Enter writes it; the next Enter sends', async () => {
    await draw()
    await userEvent.type(box(), 'Fix @')
    await waitFor(() => expect(offered()).toEqual(['src/', 'README.md', 'api']))
    await userEvent.type(box(), 'c')
    await waitFor(() => expect(offered()).toEqual(['cart.jssrc', 'checkout/src/pages']))
    expect(box()).toHaveAttribute('aria-activedescendant', screen.getAllByRole('option')[0].id)
    await userEvent.keyboard('{ArrowDown}{ArrowUp}{Enter}')
    expect(box()).toHaveValue('Fix @src/cart.js ')
    expect(box()).toHaveFocus()
    expect(offered()).toEqual([])
    expect(sent).not.toHaveBeenCalled()
    await userEvent.keyboard('now{Enter}')
    expect(sent).toHaveBeenCalledWith('Fix @src/cart.js now')
  })

  it('looks inside a folder with Tab, and takes the whole of it with Enter', async () => {
    await draw()
    await userEvent.type(box(), 'Look at @')
    await waitFor(() => expect(offered()).toHaveLength(3))
    await userEvent.tab()
    expect(box()).toHaveValue('Look at @src/')
    await waitFor(() => expect(offered()).toEqual(['src/all of it', 'pages/', 'cart.js']))
    await userEvent.keyboard('{Enter}')
    expect(box()).toHaveValue('Look at @src/ ')
    expect(sent).not.toHaveBeenCalled()
  })

  it('points into another project by its name', async () => {
    await draw()
    await userEvent.type(box(), 'As in @')
    await userEvent.click(await screen.findByRole('option', { name: 'api' }))
    expect(box()).toHaveValue('As in @api/ ')
    await userEvent.type(box(), 'and @api/')
    await waitFor(() => expect(offered()).toEqual(['api/all of it', 'db/']))
  })

  it('keeps the row that one presses while more come in over it', async () => {
    await draw()
    await userEvent.type(box(), '@')
    const row = await screen.findByRole('option', { name: 'api' })
    await waitFor(() => expect(offered()).toEqual(['src/', 'README.md', 'api']))
    expect(screen.getByRole('option', { name: 'api' })).toBe(row)
  })

  it('has the names of the repositories before the paths of a talk about several', async () => {
    await draw(['/src/api'])
    await userEvent.type(box(), '@')
    await waitFor(() => expect(offered()).toEqual(['shop', 'api']))
    await userEvent.type(box(), 'c')
    await waitFor(() => expect(offered()).toEqual(['cart.jssrc', 'checkout/src/pages']))
    await userEvent.keyboard('{Enter}')
    expect(box()).toHaveValue('@shop/src/cart.js ')
  })

  it('finds folders anywhere by their whole path, one with a blank in it in quotes', async () => {
    await draw()
    await userEvent.type(box(), '@/home/me/')
    await waitFor(() => expect(offered()).toEqual(['/home/me/all of it', 'notes/', 'my talks/']))
    await userEvent.click(screen.getByRole('option', { name: 'my talks/' }))
    expect(box()).toHaveValue('@"/home/me/my talks/" ')
  })

  it('is sent away with Escape, and stays away; what the key wrote goes with it', async () => {
    await draw()
    await userEvent.type(box(), 'Use @c')
    await waitFor(() => expect(offered()).toHaveLength(2))
    await userEvent.keyboard('{Escape}a')
    expect(offered()).toEqual([])
    await userEvent.keyboard('{Enter}')
    expect(sent).toHaveBeenCalledWith('Use @ca')
    const key = screen.getByRole('button', { name: 'Point at a file, a folder or a project' })
    await userEvent.click(key)
    expect(box()).toHaveValue('Use @ca @')
    await waitFor(() => expect(offered()).toHaveLength(3))
    await userEvent.click(key)
    expect(offered()).toEqual([])
    expect(box()).toHaveValue('Use @ca ')
  })

  it('needs no list for an address, nor for a path that is written out', async () => {
    await draw()
    await userEvent.type(box(), 'Write to ada@c')
    await new Promise((resolve) => setTimeout(resolve, 120))
    expect(offered()).toEqual([])
    await userEvent.clear(box())
    await userEvent.click(box())
    await userEvent.paste('Fix @src/cart.js')
    await waitFor(() => expect(box()).not.toHaveAttribute('aria-activedescendant'))
    await new Promise((resolve) => setTimeout(resolve, 120))
    await userEvent.keyboard('{Enter}')
    expect(sent).toHaveBeenCalledWith('Fix @src/cart.js')
  })
})

it('marks the places in a message, and leaves its words as they are', () => {
  const { container } = render(
    <p data-testid="said">
      <MentionText text="See @src/cart.js, @api and @media; mail ada@c.dev." names={['api']} />
    </p>,
  )
  expect(screen.getByTestId('said')).toHaveTextContent('See @src/cart.js, @api and @media; mail ada@c.dev.')
  expect([...container.querySelectorAll('[data-slot="place"]')].map((one) => one.textContent)).toEqual(['@src/cart.js', '@api'])
})

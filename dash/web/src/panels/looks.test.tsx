import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useState } from 'react'
import type { Shot } from '@/lib/forge'
import { screensOf } from '@/lib/looks'
import { showRunLooks } from '@/lib/run-looks'
import { saveBytes } from '@/lib/save'
import { pngAnswer } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import { askedFor, merged, reviewed, runDetail, shot, task, taskDetail } from '@/test/runs'
import { LookViewer } from './look-viewer'
import { LookTiles, RunLooksViewer, RunLookTiles } from './looks'

vi.mock('@/lib/save', () => ({ saveBytes: vi.fn(async () => {}) }))

afterEach(() => {
  act(() => showRunLooks(null))
  cleanup()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

const start = shot('1-start.png', { title: 'The start page' })
const cart = shot('2-cart.png', { title: 'The cart', route: '/cart', state: 'two things in it' })
const phone = shot('3-phone.png', { title: 'The start page on a phone', width: 390 })
const detail = taskDetail({
  screenshots: merged([start, cart, phone]),
  review_screens: reviewed({ before: [start, phone], after: [start, cart, phone] }),
  capture_request: askedFor([start], 'the start page'),
})
const { screens } = screensOf('/api/runs/k1/tasks/cart', detail)
const { screens: gone } = screensOf('/api/runs/gone/tasks/cart', detail) // forge has none of these pictures any more
// Each picture says where it is from, so that a test sees which one is there.
const ENDS = { 'qa-screens/before': 1765900320, 'qa-screens/after': 1765900320, 'capture-request': 1765900200, screenshots: 1765900440 }
const pictures = (run = 'k1', id = 'cart') =>
  Object.fromEntries(
    Object.entries(ENDS).flatMap(([folder, v]) =>
      [start, cart, phone].map(({ file }) => [`GET /api/runs/${run}/tasks/${id}/${folder}/${file}?v=${v}`, pngAnswer(`${id} ${folder} ${file}`)]),
    ),
  )

const viewer = () => within(screen.getByRole('dialog'))
const key = (name: string) => viewer().getByRole('button', { name, exact: true } as { name: string })
// What the viewer shows: which picture, and the look whose key is pressed.
const shows = () => {
  const img = viewer().getAllByRole('img').find((one) => !one.classList.contains('invisible'))!
  return [atob(img.getAttribute('src')!.split(',')[1]), viewer().getByRole('group', { name: 'Which look' }).querySelector('[data-pressed]')?.textContent]
}
const showing = (picture: string, look?: string) => waitFor(() => expect(shows()).toEqual([picture, look]))

function Stage({ first = screens[0].id, of = screens }: { first?: string | null; of?: typeof screens }) {
  const [at, setAt] = useState<string | null>(first)
  return <LookViewer screens={of} at={at} onAt={setAt} />
}

describe('the pictures of the pages, small', () => {
  it('show each page as it looks now, and a press shows it whole', async () => {
    await renderPanel(<LookTiles screens={screens} />, { routes: pictures() })
    const tiles = screen.getAllByRole('button')
    expect(tiles.map((one) => one.getAttribute('aria-label'))).toEqual([
      'Show The start page, 1280 wide',
      'Show The cart, 1280 wide, two things in it',
      'Show The start page on a phone, 390 wide',
    ])
    expect(tiles.map((one) => one.textContent)).toEqual(['The start page1280', 'The cart1280two things in it', 'The start page on a phone390'])
    expect(tiles[1].title).toBe('The cart · /cart · 1280 wide · two things in it')
    await waitFor(() => expect(tiles[1].querySelector('img')?.src).toBe(`data:image/png;base64,${btoa('cart screenshots 2-cart.png')}`))
    await userEvent.click(tiles[1])
    await showing('cart screenshots 2-cart.png', 'Merged')
    expect(viewer().getByText('2 of 3')).toBeTruthy()
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(document.activeElement).toBe(tiles[1])
  })

  it('are six, and the others for one press', async () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ ...screens[0], id: `${i}`, name: `Page ${i}` }))
    await renderPanel(<LookTiles screens={many} />)
    expect(screen.getAllByRole('listitem')).toHaveLength(6)
    await userEvent.click(screen.getByRole('button', { name: 'Show all 8' }))
    expect(screen.getAllByRole('listitem')).toHaveLength(8)
    await userEvent.click(screen.getByRole('button', { name: 'Show fewer' }))
    expect(screen.getAllByRole('listitem')).toHaveLength(6)
  })

  it('say where one is gone', async () => {
    await renderPanel(<LookTiles screens={gone} />)
    expect(await screen.findAllByText('The picture is not there')).toHaveLength(3)
  })
})

describe('what stands out on the pages', () => {
  const covered = 'A click on "Start" does not reach it.'
  const missing = 'A file did not load.'
  const noted = (shown: Shot, ...notes: string[]): Shot => ({ ...shown, notes })
  const pages = (now: Shot[], before: Shot[] = []) =>
    screensOf('/api/runs/k1/tasks/cart', taskDetail({ screenshots: merged(now), review_screens: reviewed({ before }) })).screens
  const said = () => within(screen.getByRole('list', { name: 'What stands out' })).getAllByRole('button')

  it('is told under them and marked on each, and a press on it shows the page', async () => {
    const now = pages([noted(start, covered), noted(phone, covered, missing)], [noted(start, missing)])
    await renderPanel(<LookTiles screens={now} />, { routes: pictures() })
    expect(within(screen.getByRole('list', { name: 'The pages' })).getAllByRole('button').map((one) => one.getAttribute('aria-label'))).toEqual([
      'Show The start page, 1280 wide: 1 thing stands out',
      'Show The start page on a phone, 390 wide: 1 thing stands out',
    ])
    expect(said().map((one) => one.textContent)).toEqual([`${covered}The start page and The start page on a phone`])
    await userEvent.click(screen.getByRole('button', { name: 'Show 1 that stood out before' }))
    expect(said().map((one) => one.textContent)).toEqual([`${covered}The start page and The start page on a phone`, `${missing}The start page on a phone, 390 wide · as before the change`])
    await userEvent.click(said()[1])
    expect(viewer().getByRole('heading', { name: 'The start page on a phone' })).toBeTruthy()
    await userEvent.keyboard('{Escape}')
    await userEvent.click(screen.getByRole('button', { name: 'Show less of what stands out' }))
    expect(said()).toHaveLength(1)
  })

  it('is three things at once, and nothing where nothing does', async () => {
    await renderPanel(<LookTiles screens={pages([noted(start, 'One.', 'Two.', 'Three.', 'Four.')], [noted(start, 'Four.')])} />)
    expect(said()).toHaveLength(3)
    cleanup()
    await renderPanel(<LookTiles screens={pages([noted(start, 'One.', 'Two.', 'Three.', 'Four.', 'Five.')], [noted(start, 'Five.')])} />)
    await userEvent.click(screen.getByRole('button', { name: 'Show all 5 that stand out' }))
    expect(said()).toHaveLength(5)
    cleanup()
    // What there was before is one press away, and no mark says that it is new.
    await renderPanel(<LookTiles screens={pages([noted(start, missing)], [noted(start, missing)])} />)
    expect(screen.queryByRole('list', { name: 'What stands out' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Show The start page, 1280 wide' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Show 1 that stood out before' })).toBeTruthy()
    cleanup()
    await renderPanel(<LookTiles screens={pages([start])} />)
    expect(screen.queryByRole('button', { name: /stand|stood/ })).toBeNull()
  })

  it('stands beside each picture, of the look that is shown', async () => {
    const now = pages([noted(start, covered, missing), cart], [noted(start, missing)])
    await renderPanel(<Stage first={now[0].id} of={now} />, { routes: pictures() })
    await showing('cart screenshots 1-start.png', 'Merged')
    const beside = () => viewer().getByRole('region', { name: 'What stands out' })
    expect(within(beside()).getAllByRole('listitem').map((one) => one.textContent)).toEqual([covered, `${missing}As before the change`])
    await userEvent.click(key('Before'))
    expect(within(beside()).getAllByRole('listitem').map((one) => one.textContent)).toEqual([missing])
    // It keeps its room from page to page.
    await userEvent.click(key('The next page'))
    expect(beside().textContent).toBe('What stands outNothing was noted on this picture.')
    cleanup()
    await renderPanel(<Stage />, { routes: pictures() })
    await showing('cart screenshots 1-start.png', 'Merged')
    expect(viewer().queryByRole('region')).toBeNull() // nothing was noted on any of them
  })
})

describe('the viewer', () => {
  it('has a key for each look of the page, and keeps the one asked for from page to page', async () => {
    await renderPanel(<Stage />, { routes: pictures() })
    await showing('cart screenshots 1-start.png', 'Merged')
    expect(viewer().getByText('With the task merged, and all that was merged before it.')).toBeTruthy()
    await userEvent.click(key('Before'))
    await showing('cart qa-screens/before 1-start.png', 'Before')
    expect(viewer().getByText('As it was before the task.')).toBeTruthy()
    await userEvent.click(key('The next page')) // a page that was not there before
    await showing('cart screenshots 2-cart.png', 'Merged')
    expect(viewer().getByRole('group', { name: 'Which look' }).textContent).toBe('In reviewMerged')
    await userEvent.click(key('The next page'))
    await showing('cart qa-screens/before 3-phone.png', 'Before')
  })

  it('goes from page to page with the arrows, also after a press on a look and at the end', async () => {
    await renderPanel(<Stage />, { routes: pictures() })
    await showing('cart screenshots 1-start.png', 'Merged')
    const page = viewer().getByRole('group', { name: 'The page' })
    expect(document.activeElement).toBe(page)
    await userEvent.keyboard('{ArrowLeft}') // there is none
    expect(viewer().getByText('1 of 3')).toBeTruthy()
    await userEvent.keyboard('{Shift>}{ArrowRight}{/Shift}')
    expect(viewer().getByText('1 of 3')).toBeTruthy()
    await userEvent.keyboard('{ArrowRight}')
    expect(viewer().getByText('2 of 3')).toBeTruthy()
    await userEvent.click(key('In review'))
    expect(document.activeElement).toBe(page)
    await userEvent.keyboard('{ArrowLeft}')
    await showing('cart qa-screens/after 1-start.png', 'In review')
    // The key that goes on is off at the end. The focus does not go with it.
    await userEvent.click(key('The next page'))
    await userEvent.click(key('The next page'))
    expect((key('The next page') as HTMLButtonElement).disabled).toBe(true)
    expect(document.activeElement).toBe(page)
    await userEvent.keyboard('{ArrowLeft}')
    expect(viewer().getByText('2 of 3')).toBeTruthy()
  })

  it('leaves the arrows to the looks while one goes through them by the keys', async () => {
    await renderPanel(<Stage />, { routes: pictures() })
    await showing('cart screenshots 1-start.png', 'Merged')
    act(() => key('Before').focus())
    await userEvent.keyboard('{ArrowRight}{Enter}')
    await showing('cart capture-request 1-start.png', 'At work')
    expect(viewer().getByText('1 of 3')).toBeTruthy()
    expect(document.activeElement).toBe(key('At work'))
  })

  it('shows how it was for as long as the picture is held', async () => {
    await renderPanel(<Stage />, { routes: pictures() })
    await showing('cart screenshots 1-start.png', 'Merged')
    const held = () => viewer().getAllByRole('img', { hidden: true })[0]
    expect(viewer().getByText('Hold the picture to see it before.')).toBeTruthy()
    fireEvent.pointerDown(held(), { button: 0, pointerType: 'mouse' })
    await showing('cart qa-screens/before 1-start.png', 'Before')
    fireEvent.pointerUp(window)
    await showing('cart screenshots 1-start.png', 'Merged')
    // From how it was the hold shows how it is.
    await userEvent.click(key('Before'))
    expect(viewer().getByText('Hold the picture to see it now.')).toBeTruthy()
    fireEvent.pointerDown(held(), { button: 0, pointerType: 'mouse' })
    await showing('cart screenshots 1-start.png', 'Merged')
    fireEvent.blur(window)
    await showing('cart qa-screens/before 1-start.png', 'Before')
    fireEvent.pointerDown(held(), { button: 0, pointerType: 'touch' }) // a finger scrolls
    await showing('cart qa-screens/before 1-start.png', 'Before')
  })

  it('has nothing to hold it against where there was no page before', async () => {
    await renderPanel(<Stage first={screens[1].id} />, { routes: pictures() })
    await showing('cart screenshots 2-cart.png', 'Merged')
    expect(viewer().queryByText(/^Hold the picture/)).toBeNull()
  })

  it('shows a picture with more dots to the inch as wide as the page was', async () => {
    await renderPanel(<Stage first={screens[2].id} />, { routes: pictures() })
    await showing('cart screenshots 3-phone.png', 'Merged')
    const [img] = viewer().getAllByRole('img').filter((one) => !one.classList.contains('invisible')) as HTMLImageElement[]
    const loaded = (naturalWidth: number) => {
      Object.defineProperty(img, 'naturalWidth', { value: naturalWidth, configurable: true })
      fireEvent.load(img)
      return img.style.width
    }
    expect([loaded(390), loaded(400), loaded(1170)]).toEqual(['390px', '400px', '390px'])
  })

  it('saves the picture that is there, by a name that says which', async () => {
    await renderPanel(<Stage />, { routes: pictures() })
    await showing('cart screenshots 1-start.png', 'Merged')
    await userEvent.click(key('Save this picture'))
    await userEvent.click(key('In review'))
    await showing('cart qa-screens/after 1-start.png', 'In review')
    await userEvent.click(key('Save this picture'))
    const saved = vi.mocked(saveBytes).mock.calls.map(([name, bytes]) => [name, new TextDecoder().decode(bytes as Uint8Array)])
    expect(saved).toEqual([
      ['1-start.png', 'cart screenshots 1-start.png'],
      ['1-start-in-review.png', 'cart qa-screens/after 1-start.png'],
    ])
  })

  it('says that a picture is gone, and that a page is', async () => {
    await renderPanel(<Stage of={gone} />)
    await waitFor(() => expect(viewer().getAllByText('This picture is not there any more.').length).toBe(4))
    cleanup()
    await renderPanel(<Stage first="9-other.png" />)
    expect(viewer().getByText('These pictures are not there any more.')).toBeTruthy()
    await userEvent.click(key('Close'))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
})

describe('the pictures of a whole run', () => {
  const there = { images: 3, taking: null, at: 1 }
  const run = runDetail({ tasks: [task({ id: 'cart', merged_at: 1, screens: there }), task({ id: 'totals', merged_at: 2, screens: there })] })
  const totals = taskDetail({ screenshots: merged([start, cart]), review_screens: reviewed({ before: [start, cart], after: [start, cart] }) })
  const routes = { '/api/runs/k1/tasks/cart': detail, '/api/runs/k1/tasks/totals': totals, ...pictures(), ...pictures('k1', 'totals') }

  it('stand beside its page, and have their room while they are read', async () => {
    let answer = (_detail: unknown) => {}
    const first = new Promise((done) => (answer = done))
    await renderPanel(<RunLookTiles run={run} />, { routes: { ...routes, 'GET /api/runs/k1/tasks/cart': () => first } })
    expect(screen.getAllByRole('listitem', { hidden: true })).toHaveLength(3)
    expect(screen.queryByRole('button')).toBeNull()
    await act(async () => answer(detail))
    expect((await screen.findAllByRole('button')).map((one) => one.getAttribute('aria-label'))).toEqual([
      'Show The start page on a phone, 390 wide',
      'Show The start page, 1280 wide',
      'Show The cart, 1280 wide, two things in it',
    ])
  })

  it('say what is wrong with them in the place of their own', async () => {
    await renderPanel(<RunLookTiles run={run} />, { routes: { '/api/runs/k1/tasks/cart': taskDetail(), '/api/runs/k1/tasks/totals': taskDetail() } })
    expect(await screen.findByText('These pictures are not there any more.')).toBeTruthy()
    cleanup()
    await renderPanel(<RunLookTiles run={run} />)
    expect((await screen.findByRole('alert')).textContent).toMatch(/^forge could not read the pictures: /)
    cleanup()
    await renderPanel(<RunLookTiles run={run} />, { routes: { ...routes, 'GET /api/runs/k1/tasks/cart': () => new Response('{}', { status: 500 }) } })
    expect((await screen.findAllByRole('button')).map((one) => one.getAttribute('aria-label'))).toEqual(['Show The start page, 1280 wide', 'Show The cart, 1280 wide, two things in it'])
  })

  it('open over whatever is there, for the run that they were asked of', async () => {
    const h = await renderPanel(<RunLooksViewer />, { routes })
    expect(screen.queryByRole('dialog')).toBeNull()
    act(() => showRunLooks('k1'))
    expect(viewer().getByText(/pictures/)).toBeTruthy() // on their way
    h.send('run:k1', run)
    await showing('cart screenshots 3-phone.png', 'Now')
    await userEvent.keyboard('{ArrowRight}')
    await showing('totals screenshots 1-start.png', 'Now')
    await userEvent.click(key('Before'))
    await showing('cart qa-screens/before 1-start.png', 'Before')
    expect(viewer().getByText('As it was before cart.')).toBeTruthy()
    await userEvent.click(key('Close'))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    // Asked for once more it begins with the first page.
    act(() => showRunLooks('k1'))
    await showing('cart screenshots 3-phone.png', 'Now')
  })

  it('say why they cannot be shown', async () => {
    const h = await renderPanel(<RunLooksViewer />)
    act(() => showRunLooks('k1'))
    h.send('run:k1', run)
    expect(await viewer().findByRole('alert')).toBeTruthy()
  })
})

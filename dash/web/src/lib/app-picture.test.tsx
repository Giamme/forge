import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { pngAnswer } from '@/test/fakes'
import { usePicture } from './app-picture'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function Picture({ address }: { address: string }) {
  const { url, lost } = usePicture(address)
  return <output>{lost ? 'lost' : url || 'comes'}</output>
}

const says = () => screen.getByRole('status').textContent
const asked: { path: string; init?: RequestInit; answer: (answer: Response) => void }[] = []

// The app as it answers when the test says so. A request that is given up ends as in a browser.
function app() {
  asked.length = 0
  vi.stubGlobal(
    'fetch',
    vi.fn(
      (path: string, init?: RequestInit) =>
        new Promise<Response>((answer, end) => {
          init?.signal?.addEventListener('abort', () => end(new DOMException('given up', 'AbortError')))
          asked.push({ path, init, answer })
        }),
    ),
  )
}

const comes = async (n: number, words: string) => {
  await act(async () => asked[n].answer(pngAnswer(words)))
  await waitFor(() => expect(says()).toBe(`data:image/png;base64,${btoa(words)}`))
}

describe('a picture at an address of the app', () => {
  it('is asked for once, with the token, however many show it', async () => {
    app()
    render(
      <>
        <Picture address="/api/once.png" />
        <Picture address="/api/once.png" />
      </>,
    )
    expect(screen.getAllByRole('status').map((one) => one.textContent)).toEqual(['comes', 'comes'])
    expect(asked.map(({ path }) => path)).toEqual(['/api/once.png'])
    expect(new Headers(asked[0].init?.headers).has('X-Forge-Dash-Token')).toBe(true)
    await act(async () => asked[0].answer(pngAnswer('a')))
    await waitFor(() => expect(screen.getAllByRole('status').map((one) => one.textContent)).toEqual(['data:image/png;base64,YQ==', 'data:image/png;base64,YQ==']))
  })

  it('is there at once when it is looked at again', async () => {
    app()
    const { rerender } = render(<Picture address="/api/first.png" />)
    await comes(0, 'first')
    rerender(<Picture address="/api/second.png" />)
    expect(says()).toBe('comes')
    await comes(1, 'second')
    rerender(<Picture address="/api/first.png" />)
    expect(says()).toBe(`data:image/png;base64,${btoa('first')}`)
    expect(asked).toHaveLength(2)
  })

  it('is let go of once many others were looked at since', async () => {
    app()
    const { rerender } = render(<Picture address="/api/old.png" />)
    await comes(0, 'old')
    for (let n = 1; n <= 23; n++) {
      rerender(<Picture address={`/api/${n}.png`} />)
      await comes(n, `${n}`)
    }
    rerender(<Picture address="/api/old.png" />)
    expect([says(), asked.length]).toEqual([`data:image/png;base64,${btoa('old')}`, 24])
    rerender(<Picture address="/api/24.png" />)
    await comes(24, '24')
    rerender(<Picture address="/api/1.png" />) // the one looked at longest ago
    expect(says()).toBe('comes')
  })

  it('is given up when nobody waits for it, and asked for anew after that', async () => {
    app()
    const { rerender } = render(<Picture address="/api/slow.png" />)
    rerender(<Picture address="data:image/png;base64,YQ==" />)
    expect(asked[0].init?.signal?.aborted).toBe(true)
    expect(says()).toBe('data:image/png;base64,YQ==') // not one of the app's: shown as it is, and never asked for
    rerender(<Picture address="/api/slow.png" />)
    await comes(1, 'slow')
    expect(asked).toHaveLength(2)
  })

  it('says that it is gone, and is looked for again the next time', async () => {
    app()
    const { rerender } = render(<Picture address="/api/gone.png" />)
    await act(async () => asked[0].answer(new Response('{}', { status: 404 })))
    await waitFor(() => expect(says()).toBe('lost'))
    rerender(<Picture address="data:," />)
    rerender(<Picture address="/api/gone.png" />)
    expect(says()).toBe('comes')
    await comes(1, 'back')
  })
})

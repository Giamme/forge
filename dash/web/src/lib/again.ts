// What the page asks the app for can get lost although the app runs. When the computer's network changes (a laptop
// wakes, a VPN comes up, Docker starts a container), a browser drops every request that waits for a connection, those
// to this computer too. Nothing tells the page when it may ask again, so what does no harm when it is asked twice is
// asked again here, after a moment: a read, a setting, the code of a panel.

// The waits before each new try, in ms. The network of a computer that wakes changes several times in a few seconds.
export const WAITS = [150, 600, 2500]

const NOT_LOADED = /dynamically imported module|Importing a module script failed|Unable to preload CSS/i

export const NO_ANSWER = 'the app did not answer'

// unanswered is whether a request had no answer at all. What the app refuses is an answer.
export const unanswered = (error: unknown): boolean => error instanceof TypeError

// notLoaded is whether code did not come, as Chrome, Firefox, Safari and Vite say it, and not that it failed.
export const notLoaded = (error: unknown): boolean => error instanceof Error && NOT_LOADED.test(error.message)

// again asks, and asks again while what it asked for is lost.
export async function again<T>(ask: () => Promise<T>, lost: (error: unknown) => boolean = unanswered): Promise<T> {
  for (const wait of WAITS) {
    try {
      return await ask()
    } catch (error) {
      if (!lost(error)) throw error
    }
    await new Promise((over) => setTimeout(over, wait))
  }
  return ask()
}

// The stylesheets that did not come. Code that needs one asks for it once (Vite), and would go on without it.
const missing = new Set<HTMLLinkElement>()
if (typeof window !== 'undefined') {
  const note = (event: Event) => {
    if (event.target instanceof HTMLLinkElement && event.target.rel === 'stylesheet') missing.add(event.target)
  }
  window.addEventListener('error', note, true)
}

function stylesheets(): Promise<unknown> {
  return Promise.all(
    [...missing].map((link) => {
      const next = link.cloneNode() as HTMLLinkElement
      const come = new Promise((resolve, reject) => {
        next.onload = resolve
        next.onerror = () => reject(new Error(`Unable to preload CSS for ${link.href}`))
      })
      missing.delete(link)
      link.replaceWith(next)
      return come
    }),
  )
}

// loadCode loads a part of the app's own code that comes when it is first needed.
export function loadCode<T>(load: () => Promise<T>): Promise<T> {
  return again(async () => {
    await stylesheets()
    return load()
  }, notLoaded)
}

// Links to other sites. `forge dash open` shows the app in a window of its own, a browser's --app
// window on a browser profile of the app's own, with none of the user's sign-ins: a link to another
// site opens in the user's default browser instead, through the app (POST /app/open-url). In a browser
// tab it opens in a new tab, as any link does.
import { api } from './api'

// The app's own window: a browser window with no tabs and no address bar.
export function inAppWindow(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches
}

// The address of href when it is on another site (http or https), else null.
export function outsideAddress(href: string): URL | null {
  try {
    const url = new URL(href, window.location.href)
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.origin !== window.location.origin ? url : null
  } catch {
    return null
  }
}

// openOutside opens href in a new tab that cannot reach back into the app; from the app's own window,
// an address of another site opens where the user browses.
export function openOutside(href: string) {
  const url = outsideAddress(href)
  const tab = () => window.open(url?.href ?? href, '_blank', 'noopener,noreferrer')
  if (url && inAppWindow()) {
    api.post('/app/open-url', { url: url.href }).catch(tab)
    return
  }
  tab()
}

// followOutside is a link's click (and middle click): in the app's window, a link to another site
// opens in the user's browser; anywhere else the browser follows it.
export function followOutside(event: { currentTarget: HTMLAnchorElement; button: number; preventDefault(): void }) {
  if (event.button > 1 || !inAppWindow() || !outsideAddress(event.currentTarget.href)) return
  event.preventDefault()
  openOutside(event.currentTarget.href)
}

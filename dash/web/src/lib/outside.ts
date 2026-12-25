// Links to other sites. `forge dash open` shows the app in a window of its own: the app's desktop
// window (lib/desktop.ts), or a browser's --app window on a browser profile of the app's own, with none
// of the user's sign-ins. There a link to another site opens in the user's default browser instead,
// through the app (POST /app/open-url). In a browser tab it opens in a new tab, as any link does.
import { toast } from '@/components/ui/toast'
import { api } from './api'
import { copyText } from './clipboard'
import { inDesktop } from './desktop'

// The app's own window: the desktop window, or a browser window with no tabs and no address bar.
export function inAppWindow(): boolean {
  return inDesktop() || (typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches)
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
// an address of another site opens where the user browses. Where no browser comes, a window of a browser's
// has tabs of its own, and the desktop window hands the address over.
export function openOutside(href: string) {
  const url = outsideAddress(href)
  const tab = () => window.open(url?.href ?? href, '_blank', 'noopener,noreferrer')
  if (url && inAppWindow()) {
    api.post('/app/open-url', { url: url.href }).catch(() => (inDesktop() ? handOver(url.href) : tab()))
    return
  }
  tab()
}

function handOver(address: string) {
  const copy = () => void copyText(address).catch(() => undefined)
  toast.add({ title: 'No browser opened', description: address, data: { lamp: 'red' }, actionProps: { children: 'Copy the address', onClick: copy } })
}

// followOutside is a link's click (and middle click): in the app's window, a link to another site
// opens in the user's browser; anywhere else the browser follows it.
export function followOutside(event: { currentTarget: HTMLAnchorElement; button: number; preventDefault(): void }) {
  if (event.button > 1 || !inAppWindow() || !outsideAddress(event.currentTarget.href)) return
  event.preventDefault()
  openOutside(event.currentTarget.href)
}

// watchOutsideLinks sends every other link to another site the app's window is asked to follow to the
// user's browser too (a link in a report, say): the window has no address bar or back button to come
// back by. A link's own handler (followOutside) has had the click first. One of the app's own that is pressed as for
// a new tab (with the middle button, or a key held) goes there in the desktop window, which has no second one:
// on Windows the webview would open a bare window for it.
export function watchOutsideLinks(): () => void {
  const follow = (event: MouseEvent) => {
    if (event.defaultPrevented || event.button > 1 || !inAppWindow()) return
    const link = event.target instanceof Element ? event.target.closest('a[href]') : null
    if (!(link instanceof HTMLAnchorElement) || link.hasAttribute('download')) return
    if (outsideAddress(link.href)) {
      event.preventDefault()
      openOutside(link.href)
    } else if (inDesktop() && link.hash && (event.button || event.ctrlKey || event.metaKey || event.shiftKey)) {
      event.preventDefault()
      window.location.hash = link.hash
    }
  }
  window.addEventListener('click', follow)
  window.addEventListener('auxclick', follow)
  return () => {
    window.removeEventListener('click', follow)
    window.removeEventListener('auxclick', follow)
  }
}

// A window can be opened with its extensions turned off: its address then says ?extensions=off, and nothing that an
// extension adds is in it, whatever is on. It is the way to Manage when one of them breaks the window: the page that
// says that the window stopped offers it (workbench/AppStopped.tsx), and so does `forge dash open --no-extensions`.
// Only this window has it, for as long as its address says so. No setting changes.
const PARAM = 'extensions'

export function extensionsOff(search: string = window.location.search): boolean {
  return new URLSearchParams(search).get(PARAM) === 'off'
}

// startAddress is this window's address with its extensions turned off, or on again, and the page to open there.
export function startAddress(off: boolean, page: string = window.location.hash): string {
  const url = new URL(window.location.href)
  if (off) url.searchParams.set(PARAM, 'off')
  else url.searchParams.delete(PARAM)
  url.hash = page
  return url.href
}

// start loads the window again that way. The address changes before the #, so the browser loads the page anew.
export function start({ extensions, page }: { extensions: boolean; page?: string }) {
  window.location.assign(startAddress(!extensions, page))
}

// What Tab stops on in the app's own page.
const TABBABLE =
  'a[href], button, input:not([type="hidden"]), select, textarea, iframe, summary, [contenteditable=""], [contenteditable="true"], [tabindex]'

// tabbables lists what Tab stops on under root, in the page's order: shown (a closed dock is not, dock.css), enabled, not
// taken out.
export function tabbables(root: ParentNode): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(TABBABLE)].filter((el) => {
    if (el.tabIndex < 0 || (el as HTMLButtonElement).disabled) return false
    if (el.closest('[inert], [aria-hidden="true"], [hidden]')) return false
    if (el.tagName === 'SUMMARY' && el.parentElement?.tagName !== 'DETAILS') return false
    return el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden'
  })
}

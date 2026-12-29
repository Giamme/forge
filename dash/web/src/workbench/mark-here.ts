// Ctrl A (Cmd A on a Mac) marks the words of the panel in front, or of the dialog that is open, for Ctrl C to copy. Left
// to the browser it marks every word of the window, those of the sidebar and the bars too. A field, a terminal and an
// extension's page have one of their own.
import { platform } from './keys'

const NO_TEXT = ['button', 'checkbox', 'color', 'file', 'image', 'radio', 'range', 'reset', 'submit'] // inputs that take none

export function markHere(event: KeyboardEvent): boolean {
  const [held, other] = platform() === 'mac' ? [event.metaKey, event.ctrlKey] : [event.ctrlKey, event.metaKey]
  if (event.defaultPrevented || event.key.toLowerCase() !== 'a' || !held || other || event.altKey || event.shiftKey) return false
  const target = event.target as HTMLElement | null
  if (typeof target?.closest !== 'function' || target.isContentEditable) return false
  if (target.tagName === 'TEXTAREA' || (target.tagName === 'INPUT' && !NO_TEXT.includes((target as HTMLInputElement).type))) return false
  const page = target.ownerDocument
  const group = target.closest('.dv-groupview') ?? page.querySelector('.dv-groupview.dv-active-group')
  const box =
    target.closest('[role="dialog"]:not(.dv-resize-container), [role="alertdialog"]') ??
    group?.querySelector('.dv-content-container') ??
    page.querySelector('.dv-watermark-container') // the page of all workspaces, which holds no panels
  event.preventDefault()
  if (box) page.getSelection()?.selectAllChildren(box)
  return true
}

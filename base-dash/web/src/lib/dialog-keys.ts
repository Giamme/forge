// What a dialog does with the keys: it takes them as it opens and gives them back as it closes, both there and then.
// Base UI does the first with the next frame that is drawn, and the second once the dialog has faded. What one types
// until then goes to what is behind the dialog, or nowhere: a letter after Esc, and on a slow computer the palette's
// first word, which the shell behind it has then.
import { createContext, useContext, useEffectEvent, useLayoutEffect, useRef, type RefObject } from 'react'
import { usePopupHome } from '@/components/ui/popup-home'
import { returnFocus } from './frame-focus'
import { inPopup, openerGone, pageNow } from './keys-home'
import { tabbables } from './tabbables'

// As Base UI's initialFocus and finalFocus are given.
type Target<How> = boolean | RefObject<HTMLElement | null> | ((how: How) => boolean | HTMLElement | null | void) | undefined

// DialogOpen says whether the dialog around is open: what is in it stays a moment longer, as it fades.
export const DialogOpen = createContext(false)

// useDialogKeys is for the content of a dialog, whose box popup is: what Base UI is told of the keys.
export function useDialogKeys<Opened, Closed>(popup: RefObject<HTMLElement | null>, initialFocus: Target<Opened>, finalFocus: Target<Closed>) {
  const open = useContext(DialogOpen)
  const doc = usePopupHome()?.ownerDocument ?? document // a panel's own window has one of its own
  const opener = useRef<{ at: Element | null; page?: string }>({ at: null }) // what had the keys, and on which page

  const opens = useEffectEvent(() => {
    opener.current = { at: doc.activeElement, page: pageNow() }
  })
  const closes = useEffectEvent(() => {
    const { at, page } = opener.current
    // A page that was gone to has them (KeysGoHome), as has what took them meanwhile: a new terminal, the drawer that a
    // command opened.
    if (finalFocus !== undefined || !at?.isConnected || at === doc.body || page !== pageNow()) return
    if (!popup.current || (doc.activeElement !== doc.body && !popup.current.contains(doc.activeElement))) return
    if (returnFocus(at)) (at as HTMLElement).focus({ preventScroll: true })
  })
  useLayoutEffect(() => (open ? opens() : closes()), [open])

  return {
    initialFocus: (how: Opened) => takeKeys(popup.current, initialFocus, how),
    // By then they are back, or something else has them, unless the dialog closed in a way of its own, or what opened it
    // is gone. Base UI would give them to what had them some time before that, the bell in the corner: KeysGoHome knows
    // what stands beside it.
    finalFocus: finalFocus ?? (() => !taken(doc, opener.current.at) && (!!opener.current.at?.isConnected || !openerGone()) && returnFocus(opener.current.at)),
  }
}

// takeKeys gives them to what is named, or to the first control of the box, and answers Base UI: false once they are
// there, or are to stay where they are, and else what it was told, so that it gives them itself.
export function takeKeys<How>(box: HTMLElement | null, initialFocus: Target<How>, how: How): boolean | HTMLElement | null {
  const asked = typeof initialFocus === 'function' ? initialFocus(how) : initialFocus
  if (asked === false || (asked === undefined && initialFocus !== undefined)) return false
  // A finger has the box itself, so that no keyboard comes up for a field.
  const named = initialFocus === undefined && how === 'touch' ? box : asked && asked !== true && 'current' in asked ? asked.current : asked
  if (!box || box.contains(box.ownerDocument.activeElement)) return !box && (named ?? true)
  const to = named && named !== true ? named : tabbables(box)[0]
  to?.focus({ preventScroll: true })
  return box.ownerDocument.activeElement !== to && (to ?? true)
}

// taken says whether something else has the keys by now: something in the page or in a popup that is open, not the one
// that closes, whose they were, nor what had them before.
function taken({ activeElement: at, body }: Document, opener: Element | null): boolean {
  return !!at && at !== body && at !== opener && (!at.closest('[data-base-ui-portal]') || inPopup(at))
}

// keysIn answers the finalFocus of a popup whose key goes with what is chosen in it: the first control of home gets the
// keys, which may only just be there by then, unless the person pressed something else.
export function keysIn(home: HTMLElement | null): HTMLElement | false {
  return !!home && !taken(home.ownerDocument, tabbables(home)[0] ?? null) && home
}

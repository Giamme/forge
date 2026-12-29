// Where a menu, a tip, a popover or a dialog is drawn: at the end of the app's page, or of the window that
// the panel it opens from is in, when that is a window of its own (InItsWindow).
import { createContext, useContext } from 'react'

export const PopupHome = createContext<HTMLElement | undefined>(undefined)

export function usePopupHome(): HTMLElement | undefined {
  return useContext(PopupHome)
}

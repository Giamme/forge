// Two fingers that pinch in the app's own window, whose web view says nothing of them on Linux, and makes the whole page larger
// on Windows. The extensions' pages have the same mend, so it stands in their kit.
// @ts-expect-error -- plain JavaScript, served to extension pages as it is
import { mendPinches as mend, pinchAt as at } from '../../../internal/extensions/kit/pinches.js'

export interface Pinch {
  times: number // how much farther apart the fingers are than the last time
  x: number // where the pointer is, as a part of the page's width
  y: number
}

export const mendPinches = mend as (win: Window) => () => void
export const pinchAt = at as (win: Window, pinch: Pinch) => void

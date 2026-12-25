// Two fingers that pinch on a trackpad, where WebKit, which draws the app's own window on macOS and Linux, does not say it as
// other browsers do. The extensions' pages have the same mend, so it stands in their kit.
// @ts-expect-error -- plain JavaScript, served to extension pages as it is
import { mendPinches as mend, pinchAt as at } from '../../../internal/extensions/kit/pinches.js'

export interface Pinch {
  times: number // how much farther apart the fingers are than the last time
  x: number // where the pointer is, as a part of the page's width
  y: number
}

export const mendPinches = mend as (win: Window) => () => void
export const pinchAt = at as (win: Window, pinch: Pinch) => void

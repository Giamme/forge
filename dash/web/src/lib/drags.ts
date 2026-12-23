// What WebKit, which draws the app's own window on macOS and Linux, leaves out around a drag: the press after it, and on
// Linux its end. The extensions' pages have the same mend, so it stands in their kit.
// @ts-expect-error -- plain JavaScript, served to extension pages as it is
import { mendDrags as mend } from '../../../internal/extensions/kit/drags.js'

export const mendDrags = mend as (win: Window) => () => void

// The key that opens the menu of what has the keyboard, where WebKit, which draws the app's own window on macOS and Linux, tells
// the wrong one of it or nobody. The extensions' pages have the same mend, so it stands in their kit.
// @ts-expect-error -- plain JavaScript, served to extension pages as it is
import { mendMenuKey as mend } from '../../../internal/extensions/kit/menu-key.js'

const mendMenuKey = mend as (win: Window, pressed: () => boolean) => () => void

export const heedMenuKey = (win: Window) => mendMenuKey(win, () => win.document.documentElement.dataset.pressed !== undefined)

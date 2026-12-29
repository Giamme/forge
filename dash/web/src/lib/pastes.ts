// The picture that somebody pastes, of which WebKit says nothing in the app's own window on Linux. The extensions' pages have
// the same mend, so it stands in their kit.
// @ts-expect-error -- plain JavaScript, served to extension pages as it is
import { hasWords as has, mendPastes as mend } from '../../../internal/extensions/kit/pastes.js'

export const mendPastes = mend as (win: Window) => () => void

// hasWords tells whether what was copied has words in it, by its markup.
export const hasWords = has as (win: Window, markup: string) => boolean

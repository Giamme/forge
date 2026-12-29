// One beat for all the lamps on a page of what is at work. The extensions' pages have the same, so it stands in their kit.
// @ts-expect-error -- plain JavaScript, served to extension pages as it is
import { beatAsOne as asOne } from '../../../internal/extensions/kit/beat.js'

export const beatAsOne = asOne as (win: Window) => () => void

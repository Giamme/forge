// The icons an extension's pages have (internal/extensions/kit/icons.js), for the ones a manifest or a
// frame names and the app has to draw: a tile on the area bar, a tab, a key in the page header.
// @ts-expect-error -- plain JavaScript, served to extension pages as it is
import { ICONS } from '../../../internal/extensions/kit/icons.js'

export const KIT_ICONS: Readonly<Record<string, string>> = ICONS as Record<string, string>

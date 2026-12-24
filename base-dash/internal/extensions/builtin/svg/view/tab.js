// tab.js: the studio's page in a tab of its own, for one drawing of the project (~kit/tabs.js).
import { openTab, Tab } from '../~kit/tabs.js'
import { nameOf } from '../doc/library.js'

const OF = { panel: 'studio', title: nameOf }

// openAlone opens a drawing in a tab, or brings the one that it has to the front.
export const openAlone = (studio, path) => openTab(studio.bridge, OF, path, studio.setUp?.())

// tabOf is what the page is open for alone.
export const tabOf = (studio, path) =>
  new Tab(studio.bridge, path, {
    ...OF,
    all: 'All drawings',
    find: (one) => studio.library.entry(one),
    open: (one) => studio.open(one),
    names: (one) => studio.steps.names(one),
    why: () => studio.library.missing,
    look: () => studio.setUp?.(),
    draw: () => studio.draw(),
  })

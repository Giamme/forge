// tab.js: Model's page in a tab of its own, for one model or one 3D file of the project (~kit/tabs.js).
import { openTab, Tab } from '../~kit/tabs.js'
import { baseOf, wordsOf } from '../doc/library.js'
import { viewFile } from './viewed.js'

const OF = { panel: 'studio', title: (path) => (path.includes('.') ? baseOf(path) : wordsOf(baseOf(path))) }

// openAlone opens a model or a file in a tab, or brings the one that it has to the front.
export const openAlone = (studio, path) => openTab(studio.bridge, OF, path, studio.setUp?.())

// tabOf is what the page is open for alone.
export const tabOf = (studio, path) =>
  new Tab(studio.bridge, path, {
    ...OF,
    all: 'All models',
    find: (one) => studio.library.model(one) ?? studio.library.file(one),
    open: (one) => (studio.library.model(one) ? studio.open(one) : viewFile(studio, one)),
    names: (one) => studio.steps.names(one),
    why: () => studio.library.missing,
    look: () => studio.setUp?.(),
    draw: () => studio.draw(),
  })

// tab.js: Design's page in a tab of its own, for one board of the project (~kit/tabs.js).
import { openTab, Tab } from '../~kit/tabs.js'

// titleOf is what a board is called. One that is gone is still called what it was here.
const titleOf = ({ boards, lost }, name) => [...(boards ?? []), ...(lost ? [lost.board] : [])].find((one) => one.name === name)?.title ?? name
const of = (studio) => ({ panel: 'design', title: (name) => titleOf(studio, name) })

// openAlone opens a board in a tab, or brings the one that it has to the front. more is what else to do there: {put}, pictures to
// put on it, or {page}, a part of the page of all that it has.
export const openAlone = (studio, name, more) => openTab(studio.bridge, of(studio), name, studio.setUp?.(name), more)

// aloneOf is what the page is open for alone. open(name, where) shows a board, and what is asked for on it.
export const aloneOf = (studio, name, open) =>
  new Tab(studio.bridge, name, {
    ...of(studio),
    all: 'All boards',
    find: (one) => studio.boards?.find((board) => board.name === one),
    open,
    why: () => 'Its folder is gone: it was deleted, or another branch is checked out.',
    look: () => studio.setUp?.(),
    draw: () => studio.draw(),
  })

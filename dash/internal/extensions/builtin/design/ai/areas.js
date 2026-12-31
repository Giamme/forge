// areas.js: the pages of a board and the sections on them, by the titles that an AI calls them.
import { addPage, addSection, dropPage, dropSection, framesIn, on, pageOf, pagesOf, renamePage, ROOM, roomAround, sectionsOf, setSection } from '../doc/leaves.js'
import { GAP, ROW } from '../doc/edit.js'
import { quoted } from './words.js'

const alike = (one, title) => one.id === title || one.title.toLowerCase() === String(title).trim().toLowerCase()
const titles = (all) => all.map(({ title }) => quoted(title)).join(', ')

// pageCalled is the page of a board that goes by a title, by its id: a draft gets it where there is none.
export const pageCalled = (draft, title) => pagesOf(draft).find((one) => alike(one, title))?.id ?? addPage(draft, title)

// pageNamed is one that has to be there, null for the first of a board that names none.
export function pageNamed(board, title) {
  const pages = pagesOf(board)
  if (title === undefined) return pages[0] ?? null
  const found = pages.find((one) => alike(one, title))
  if (!found) throw new Error(`The board has no page ${quoted(title)}. ${pages.length ? `Its pages are ${titles(pages)}.` : 'It is one page.'}`)
  return found
}
export const pageSaid = (board, frame) => pagesOf(board).find(({ id }) => id === pageOf(board, frame))?.title ?? ''

// putInSection has a section go round some frames of a draft, those that it has already too: the one of that title on their page, or
// a new one.
export function putInSection(draft, title, ids) {
  const frames = draft.data.frames.filter(({ id }) => ids.includes(id))
  const page = pageOf(draft, frames[0])
  const there = on(draft, sectionsOf(draft), page).find((one) => alike(one, title))
  const all = there ? [...new Set([...framesIn(draft, there), ...frames])] : frames
  if (there) setSection(draft, there.id, roomAround(all))
  else addSection(draft, { title, page, ...roomAround(all) })
}

// spotIn is where the first of some new frames of a section goes: right of those that the section has, or below all that is there.
export function spotIn(draft, title, page) {
  const there = on(draft, sectionsOf(draft), page).find((one) => alike(one, title))
  const inside = there ? framesIn(draft, there) : []
  if (inside.length) return { x: Math.max(...inside.map(({ x, width }) => x + width)) + GAP, y: Math.min(...inside.map(({ y }) => y)) }
  // Its first frame stands under the first one that is there, so that the sections of a board begin in a line.
  const [frames, sections] = [on(draft, draft.data.frames, page), on(draft, sectionsOf(draft), page)]
  const all = [...frames, ...sections]
  return all.length ? { x: Math.min(...frames.map(({ x }) => x), ...sections.map(({ x }) => x + ROOM)), y: Math.max(...all.map(({ y, height }) => y + height)) + ROW + ROOM } : { x: 0, y: 0 }
}

// setAreas gives pages and sections other titles, or takes them away: {"Page 1": "Checkout", "Old": null}. A section goes without the
// frames that it has, and a page with them. It answers what it did, in words.
export function setAreas(draft, { pages = {}, sections = {} }) {
  const says = []
  const find = (all, title, what) => {
    const found = all.find((one) => alike(one, title))
    if (!found) throw new Error(`The board has no ${what} ${quoted(title)}${all.length ? `: it has ${titles(all)}` : ''}.`)
    return found
  }
  for (const [title, to] of Object.entries(pages)) {
    const one = pagesOf(draft).find((page) => alike(page, title))
    if (!one && to) {
      addPage(draft, to)
      says.push(`There is a page ${quoted(to)} now.`)
      continue
    }
    const { id } = one ?? find(pagesOf(draft), title, 'page')
    if (to === null) {
      const gone = on(draft, draft.data.frames, id).map((frame) => frame.id)
      dropPage(draft, id)
      says.push(`The page ${quoted(title)} is gone${gone.length ? `, with ${gone.join(', ')}` : ''}.`)
    } else {
      renamePage(draft, id, to)
      says.push(`The page ${quoted(title)} is called ${quoted(to)}.`)
    }
  }
  for (const [title, to] of Object.entries(sections)) {
    const { id } = find(sectionsOf(draft), title, 'section')
    if (to === null) dropSection(draft, id)
    else setSection(draft, id, { title: to })
    says.push(to === null ? `The section ${quoted(title)} is gone, and its frames stay.` : `The section ${quoted(title)} is called ${quoted(to)}.`)
  }
  return says
}

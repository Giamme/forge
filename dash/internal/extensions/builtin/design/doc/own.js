// own.js: what the project's own files say of the look of an app that comes onto a board (landing.js). The page shows which of the
// tokens it wears and what they are worth there. The files (project.js) know what one is for, the modes that the page was not seen
// in, and the tokens that no page wore: with those the whole palette of the product is at hand on the board.
import { cssOf, htmlOf } from './blend.js'
import { compare, takeIn } from './bringing.js'
import { besides, inOrder, keep, lookIn, lookOf } from './project.js'
import { tokensIn } from './tokens.js'

const NONE = { files: [], tokens: [] }

// ownLook is that look, as lookOf has it, with no files where the project says none, or the app does not let Design read them. An app
// comes as well without it, so what goes wrong here stops nothing.
export async function ownLook(bridge) {
  try {
    const found = (await lookIn(bridge)).filter(({ take }) => take)
    return found.length ? await lookOf(bridge, inOrder(found), { beside: besides(found) }) : NONE
  } catch {
    return NONE
  }
}

// goBy has tokens that came with a page (came, their names) be those of the project's files, where both say the same by one name.
// What the files say otherwise is not what the app showed.
export function goBy(draft, sheet, { tokens }, came) {
  const now = tokensIn(draft, sheet)
  const same = tokens.flatMap((token) => {
    if (!came.has(token.name)) return []
    const [row] = compare(now, [token])
    const [bare] = compare(now, [{ ...token, about: null, outdated: null, modes: {} }])
    return row.was && row.state === 'changed' && bare.state === 'same' ? [row] : []
  })
  if (same.length) takeIn(draft, same, sheet)
}

// addRest has a new sheet say the project's tokens that no page wore. One that a page asks for and does not have stays away: it would
// look otherwise than in the app.
export function addRest(draft, sheet, { tokens }, pages) {
  const asked = new Set(pages.flatMap((page) => `${htmlOf(page.tree)}${cssOf(page.all)}`.match(/--[\w-]+/g) ?? []))
  const rest = compare(tokensIn(draft, sheet), tokens).filter(({ state, token }) => state === 'new' && !asked.has(token.name))
  if (rest.length) takeIn(draft, rest, sheet)
}

// remember keeps which files a new board, or a new design system, has its tokens from: so it is told when these change.
export async function remember(bridge, name, look) {
  if (look.files.length) await keep(bridge, name, look).catch(() => {}) // it can be brought in by hand all the same
}

// only.js: whether what stands on a board is held to its design system, "our system only". A board that uses the project's own is,
// and any other where somebody says so in the pane. The extension's store keeps what they said, by the board's name: it is how one
// works on it, and no part of it.
import { doneBy, isStrict } from './health.js'
import { componentsOf } from './home.js'
import { elements, Page, value } from './markup.js'
import { ofCss, ofHtml, ofStyle, scaleOf, tokenFor } from './values.js'

const place = (name) => ({ key: `only:${name}`, scope: 'project' })

// askedOnly is what somebody said of a board, true or false, and null for nothing.
export async function askedOnly({ store }, board) {
  const { found, value } = await store.get(place(board.name)).catch(() => ({ found: false }))
  return found && typeof value === 'boolean' ? value : null
}
export const askOnly = ({ store }, board, value) => (value === isStrict(board) ? store.remove(place(board.name)) : store.set({ ...place(board.name), value }))
export const isOnly = async (bridge, board) => isStrict(board, await askedOnly(bridge, board))

// strays is what of some writing the board's system would say, or does not know, before it is anybody's page. css is a stylesheet,
// styles are [{element, style}], and html what goes into a page. It answers {values, drawn}: values are {selector, name, was, to,
// foreign}, a declaration as it is and as the system has it, null where that says none of it, with what in it no token says, {said,
// token, says}, token the nearest; and drawn are {name, node, page}, what is drawn by hand though the component name does it. work
// reads a colour that only a browser can.
export function strays(board, { css = '', styles = [], html = '' }, work) {
  const page = html ? Page.of(html) : null
  const written = [...ofCss(css), ...styles.flatMap(({ element, style }) => ofStyle(style, element)), ...(page ? ofHtml(page) : [])]
  const scale = scaleOf(board, work)
  const values = []
  for (const all of Map.groupBy(written, ({ selector, name, whole }) => `${selector} { ${name}: ${whole}`).values()) {
    const told = all.map((one) => ({ ...one, ...tokenFor(scale, one) })).filter(({ how }) => how !== null)
    if (!told.length) continue
    const [{ selector, name, whole }] = all
    const known = told.filter(({ how }) => how !== 'none').sort((a, b) => b.at - a.at)
    const to = known.length ? known.reduce((text, { at, said, token }) => `${text.slice(0, at)}var(${token})${text.slice(at + said.length)}`, whole) : null
    values.push({ selector, name, was: whole, to, foreign: told.filter(({ how }) => how === 'none').map(({ said, token, says }) => ({ said, token, says })) })
  }
  const components = componentsOf(board)
  const drawn = []
  const look = (node) => {
    if (node.type === 'element' && (value(node, 'data-component') !== null || node.svg)) return
    const one = node.type === 'element' ? doneBy(components, page, node) : null
    if (one) drawn.push({ name: one.name, node, page })
    else elements(node).forEach(look)
  }
  if (page && components.length) look(page.root)
  return { values, drawn }
}

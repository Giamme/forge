// only.js: whether what stands on a board is held to its design system, "our system only". A board that uses the project's own is,
// and any other where somebody says so in the pane. The extension's store keeps what they said, by the board's name: it is how one
// works on it, and no part of it.
import { isStrict } from './health.js'

const place = (name) => ({ key: `only:${name}`, scope: 'project' })

// askedOnly is what somebody said of a board, true or false, and null for nothing.
export async function askedOnly({ store }, board) {
  const { found, value } = await store.get(place(board.name)).catch(() => ({ found: false }))
  return found && typeof value === 'boolean' ? value : null
}
export const askOnly = ({ store }, board, value) => (value === isStrict(board) ? store.remove(place(board.name)) : store.set({ ...place(board.name), value }))
export const isOnly = async (bridge, board) => isStrict(board, await askedOnly(bridge, board))

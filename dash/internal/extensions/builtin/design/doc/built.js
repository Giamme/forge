// built.js: which picture that a run has of the app goes with which frame of the board that it builds: the one of the same route in a
// window about as wide, or the one that a person said. What they said is in the store, under built: and the board's name.
import { routeOf } from './written.js'

const NEAR = 1.6 // a window this much wider or narrower than a frame is of another size

export const keyFor = (board) => ({ key: `built:${board}`, scope: 'project' })

// pathOf is a route, or an address, as one is told from another: /shop/index.html and /shop/ are /shop.
export const pathOf = (route) => `/${String(route ?? '').replace(/^[a-z][a-z\d+.-]*:\/\/[^/?#]*/i, '').replace(/\?.*$/, '').replace(/#(?!\/).*$/, '').replace(/(\/index)?\.html?$|\/index$/i, '').replace(/^\/+|\/+$/g, '')}`

const PART = /^(:.+|\[.+\]|\{.+\}|\$.+)$/ // of a route, which stands for something else on each page: :id, [id], {id}, $id
// goesWith says how well an address fits a route: 2 for the same one, 1 for one that the route stands for, 0 for another.
export function goesWith(route, address) {
  const [a, b] = [route, address].map(pathOf)
  if (a === b) return 2
  const [parts, own] = [a, b].map((path) => path.split('/'))
  return parts.length === own.length && parts.every((part, i) => part === own[i] || (PART.test(part) && own[i])) ? 1 : 0
}

// matched gives each of some frames its picture: a Map(frame id -> picture), null for one that has none. pictures are those of
// runs.pictures, and chosen what a person said, {frame id: the id of a picture, or '' for none}.
export function matched(board, frames, pictures, chosen = {}) {
  const near = ({ width }, { wide }) => (wide ? Math.max(width / wide, wide / width) : NEAR)
  return new Map(
    frames.map((frame) => {
      const said = chosen[frame.id]
      if (said === '') return [frame.id, null]
      const own = pictures.find(({ id }) => id === said)
      if (own) return [frame.id, own]
      const route = routeOf(board, frame)
      const state = frame.source?.state ?? null
      const fits = pictures
        .map((picture) => ({ picture, by: picture.route === null ? 0 : goesWith(route, picture.route), apart: near(frame, picture), isOf: (picture.state ?? null) === state }))
        .filter(({ by, apart }) => by && apart <= NEAR)
        .sort((a, b) => b.by - a.by || b.isOf - a.isOf || a.apart - b.apart)
      return [frame.id, fits[0]?.picture ?? null]
    }),
  )
}

// saysPicture is what a picture is called in a list: "Cart, 390 wide, empty".
export const saysPicture = ({ name, width, state }) => [name, width, state].filter(Boolean).join(', ')

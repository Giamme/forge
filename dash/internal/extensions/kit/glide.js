// glide.js: the tile under the choice that is on, in the kit's tabs and segments: it glides to the next choice
// instead of jumping there. glide(row, choice) says on the row where the choice stands (--at, --down) and how large
// it is (--wide, --high), and forge-kit.css draws the tile there, behind the choices. A row that is not laid out, as
// in a page still hidden, has no such tile: the choice that is on wears its own.
const chosen = new WeakMap() // the choice of each row, and whether its tile goes there or stands there at once

function place(row) {
  const { choice, glides } = chosen.get(row)
  chosen.set(row, { choice, glides: false })
  if (!choice?.offsetWidth) {
    row.removeAttribute('data-glide')
    return
  }
  // Set first: with it the row is what the choice's place is measured from.
  if (!row.hasAttribute('data-glide')) row.dataset.glide = 'still'
  const now = { '--at': choice.offsetLeft, '--down': choice.offsetTop, '--wide': choice.offsetWidth, '--high': choice.offsetHeight }
  const moved = Object.entries(now).filter(([name, value]) => row.style.getPropertyValue(name) !== `${value}px`)
  if (moved.length === 0) return
  row.dataset.glide = glides ? 'moving' : 'still'
  for (const [name, value] of moved) row.style.setProperty(name, `${value}px`)
}

// The tile is placed once the page is laid out and before it is drawn: a page that draws all its rows anew is not laid
// out once for each of them. A row laid out anew (it shows now, it is wider, its letters came) has its tile where it
// belongs at once.
const sizes =
  typeof ResizeObserver === 'function'
    ? new ResizeObserver((changes) => {
        for (const row of new Set(changes.map(({ target }) => (chosen.has(target) ? target : target.parentElement)))) if (chosen.has(row)) place(row)
      })
    : null

export function glide(row, choice) {
  const before = chosen.get(row)
  if (before && before.choice === choice) return
  chosen.set(row, { choice, glides: row.hasAttribute('data-glide') })
  if (!sizes) return place(row)
  if (!before) sizes.observe(row)
  if (before?.choice) sizes.unobserve(before.choice)
  if (choice) sizes.observe(choice)
  else place(row)
}

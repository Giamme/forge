// glide.js: the tile under the choice that is on, in the kit's tabs and segments: it glides to the next choice
// instead of jumping there. glide(row, choice) says on the row where the choice stands (--at, --down) and how large
// it is (--wide, --high), and forge-kit.css draws the tile there, behind the choices. A row that is not laid out, as
// in a page still hidden, has no such tile: the choice that is on wears its own.
const chosen = new WeakMap()

function place(row, moving) {
  const choice = chosen.get(row)
  if (!choice?.offsetWidth) {
    row.removeAttribute('data-glide')
    return
  }
  // Set first: with it the row is what the choice's place is measured from.
  if (!row.hasAttribute('data-glide')) row.dataset.glide = 'still'
  const now = { '--at': choice.offsetLeft, '--down': choice.offsetTop, '--wide': choice.offsetWidth, '--high': choice.offsetHeight }
  const moved = Object.entries(now).filter(([name, value]) => row.style.getPropertyValue(name) !== `${value}px`)
  if (moved.length === 0) return
  row.dataset.glide = moving ? 'moving' : 'still'
  for (const [name, value] of moved) row.style.setProperty(name, `${value}px`)
}

// A row laid out anew (it shows now, it is wider, its letters came) has its tile where it belongs at once.
const sizes =
  typeof ResizeObserver === 'function'
    ? new ResizeObserver((changes) => {
        for (const row of new Set(changes.map(({ target }) => (chosen.has(target) ? target : target.parentElement)))) if (row) place(row, false)
      })
    : null

export function glide(row, choice) {
  const before = chosen.get(row)
  if (before === choice) return
  if (before) sizes?.unobserve(before)
  else sizes?.observe(row)
  chosen.set(row, choice)
  if (choice) sizes?.observe(choice)
  place(row, row.hasAttribute('data-glide'))
}

// carrying.js: what somebody drags off the shelf (shelf-pane.js) and lets go of over a body, its flat texture, or a row of the
// tree of layers. A part goes onto the surface right there, or onto the ground.
import { pointed } from './spot.js'

export const CARRIED = 'application/x-forge-shelf'

// dragged is what is under way: the browser says only of what kind it is until it is let go of.
export const dragged = {
  entry: null,
  begin(event, entry) {
    this.entry = entry
    const { dataTransfer, currentTarget } = event
    dataTransfer.setData(CARRIED, JSON.stringify({ kind: entry.kind, place: entry.place, name: entry.name }))
    dataTransfer.effectAllowed = 'copy'
    const picture = currentTarget.querySelector('.ball, .shelf-shot')
    if (picture) dataTransfer.setDragImage(picture, picture.clientWidth / 2, picture.clientHeight / 2)
  },
  end() {
    this.entry = null
  },
}

// takeCarried has the view, the flat texture and the pane with the layers take what is dragged there.
export function takeCarried(studio, pane) {
  const { stage, flat } = studio
  const takes = (event) => dragged.entry && event.dataTransfer.types.includes(CARRIED) && studio.doc && !studio.readOnly
  // over has an element take it: place(event) is where it would go there, or null, and shows that; land(entry, place) puts it.
  const over = (el, place, land, leave) => {
    el.addEventListener('dragover', (event) => {
      if (!takes(event)) return
      event.preventDefault()
      event.stopPropagation()
      event.dataTransfer.dropEffect = place(event) ? 'copy' : 'none'
    })
    el.addEventListener('dragleave', (event) => !el.contains(event.relatedTarget) && leave())
    el.addEventListener('drop', (event) => {
      if (!takes(event)) return
      event.preventDefault()
      event.stopPropagation()
      const { entry } = dragged
      const at = place(event)
      leave()
      dragged.end()
      if (at) studio.attempt(() => land(entry, at))
    })
  }
  const marks = (name) => {
    if (studio.over === name) return
    studio.over = name
    stage.changed('picked')
  }
  const onBody = (event) => {
    const { left, top } = stage.el.getBoundingClientRect()
    const [x, y] = [event.clientX - left, event.clientY - top]
    const isPart = dragged.entry.kind === 'parts'
    const hit = stage.hit(x, y, { locked: isPart })
    marks(hit?.name ?? null)
    return isPart ? (hit ?? pointed(stage, x, y)) : (hit?.name ?? null)
  }
  over(stage.el, onBody, (entry, at) => (entry.kind === 'parts' ? studio.stock.part(entry, at) : studio.stock.onBody(entry, at)), () => marks(null))
  over(flat.el, () => studio.ways.held?.name ?? null, (entry, name) => studio.stock.onBody(entry, name), () => {})
  const tree = () => pane.querySelector('.stack fd-tree')
  // lights marks the row that something would go on. It stays the same element: over one that is drawn anew meanwhile the
  // browser lets go of nothing.
  let lit = null
  const lights = (row) => {
    if (row === lit) return
    lit?.removeAttribute('data-hovered')
    row?.setAttribute('data-hovered', '')
    lit = row
  }
  const onRow = (event) => {
    const el = tree()
    if (!el?.contains(event.target)) return el?.land(), null
    if (dragged.entry.kind === 'materials') return el.land(event.clientX, event.clientY)
    // A mask goes on a layer, wherever over its row it is let go of.
    const row = event.target.closest('.fd-row')
    const on = row && studio.texturing.placeOf(row.dataset.id).path ? row : null
    lights(on)
    return on && { to: on.dataset.id, where: 'on' }
  }
  over(pane, onRow, (entry, place) => studio.stock.onRow(entry, place), () => (lights(null), tree()?.land()))
}

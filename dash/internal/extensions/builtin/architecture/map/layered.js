// layered.js: the project by its layers. In its folders the parts of one layer may stand far apart, and one folder may
// hold parts of several; here each part that has a layer stands at the top, wherever its folder is, and a folder that
// held such parts keeps only the rest. Files, links and words are those of the atlas it is made of.
import { Atlas } from './atlas.js'
import { layerOf } from './rules.js'

export function layered(atlas) {
  return atlas.once('layered', () => {
    const { parts } = atlas
    // own: a part whose layer is not that of the folder it is in. mixed: a folder that holds one.
    const own = (id) => {
      const { over, outside } = parts.get(id)
      const layer = !outside && over !== null && atlas.said(id).layer ? layerOf(atlas, id) : null
      return !!layer && layer.id !== layerOf(atlas, over)?.id
    }
    const mixed = new Set()
    const moved = []
    for (const id of parts.keys()) {
      if (id === '' || !own(id)) continue
      if (parts.get(id).over !== '') moved.push(id)
      for (const over of atlas.chain(id).slice(1, -1)) mixed.add(over)
    }
    const keeps = (id) => !own(id) && (!mixed.has(id) || parts.get(id).parts.some(keeps))

    const out = Object.assign(Object.create(Atlas.prototype), atlas, { parts: new Map(), kept: new Map(), meets: new WeakMap(), base: atlas })
    const put = (id, over, more = {}) => {
      const part = { ...parts.get(id), ...more, over, deep: over === null ? 0 : out.parts.get(over).deep + 1 }
      out.parts.set(id, part)
      if (id === '') part.parts = [...part.parts.filter((child) => own(child) || keeps(child)).map((child) => put(child, '')), ...moved.map((child) => put(child, '', { from: parts.get(child).over }))]
      // What is in a file stays as it is.
      else if (part.kind === 'file') part.parts = [...part.parts]
      else if (!mixed.has(id)) part.parts = part.parts.map((child) => put(child, id))
      else {
        // Its sums are those of what is left.
        Object.assign(part, { rest: true, files: 0, unread: 0, lines: 0, languages: {}, changed: 0, more: 0, less: 0, count: { new: 0, gone: 0 } })
        part.parts = part.parts.filter(keeps).map((child) => put(child, id))
        for (const child of part.parts) out.sum(part, out.parts.get(child))
        out.close(part)
      }
      return id
    }
    put('', null)
    // A folder is shown as what is left of it, and by all that was taken out of it.
    out.standing = (id) => [...Atlas.prototype.standing.call(out, id), ...(mixed.has(id) ? moved.filter((one) => atlas.holds(id, one)) : [])]
    return out
  })
}
